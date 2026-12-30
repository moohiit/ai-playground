"use client";

import { useEffect, useMemo, useRef } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { TOOL_GLYPHS, toolTone, type GlyphShape, type ToolIcon } from "@/components/shared/toolIcons";

/**
 * The home page's 3D piece: the ten tools as glass tiles orbiting a model
 * core, with sparks running in (prompts) and back out (answers). A tile
 * grows under the pointer and opens its tool on click; the cards below the
 * hero are the accessible way to the same pages.
 *
 * Plain three.js through React Three Fiber: the tiles are painted on canvases
 * here, so nothing is downloaded. Only ever loaded in the browser (Hero3D).
 */

export type SceneTool = { title: string; href: string; icon: ToolIcon };

const INDIGO = "#6366f1";
const VIOLET = "#a78bfa";
const RADIUS = 3.15;
/** How far the orbit's plane leans toward the camera. */
const TILT = 0.36;
const TILE = 0.92;
const SPARKS = 30;
const DUST = 360;
const START_AT = 1.4;

function makeCanvasTexture(draw: (ctx: CanvasRenderingContext2D, size: number) => void, size: number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) draw(ctx, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  if (typeof ctx.roundRect === "function") ctx.roundRect(x, y, w, h, r);
  else ctx.rect(x, y, w, h);
}

function strokeGlyph(ctx: CanvasRenderingContext2D, shapes: GlyphShape[]) {
  for (const s of shapes) {
    if ("path" in s) {
      ctx.stroke(new Path2D(s.path));
      continue;
    }
    if ("circle" in s) {
      ctx.beginPath();
      ctx.arc(s.circle[0], s.circle[1], s.circle[2], 0, Math.PI * 2);
    } else if ("ellipse" in s) {
      ctx.beginPath();
      ctx.ellipse(s.ellipse[0], s.ellipse[1], s.ellipse[2], s.ellipse[3], 0, 0, Math.PI * 2);
    } else {
      roundedRect(ctx, s.rect[0], s.rect[1], s.rect[2], s.rect[3], s.rect[4]);
    }
    ctx.stroke();
  }
}

/** A dark glass tile with the tool's icon glowing in its colour. */
function paintTile(icon: ToolIcon) {
  const tone = toolTone(icon);
  return makeCanvasTexture((ctx, size) => {
    const pad = size * 0.06;
    const inner = size - pad * 2;
    const g = ctx.createLinearGradient(0, 0, 0, size);
    g.addColorStop(0, "rgba(39,39,58,0.96)");
    g.addColorStop(1, "rgba(14,14,26,0.96)");
    roundedRect(ctx, pad, pad, inner, inner, size * 0.2);
    ctx.fillStyle = g;
    ctx.fill();
    ctx.lineWidth = size * 0.018;
    ctx.strokeStyle = `${tone}99`;
    ctx.stroke();
    // A sheen along the top edge.
    const sheen = ctx.createLinearGradient(0, pad, 0, size * 0.5);
    sheen.addColorStop(0, "rgba(255,255,255,0.14)");
    sheen.addColorStop(1, "rgba(255,255,255,0)");
    roundedRect(ctx, pad, pad, inner, inner * 0.5, size * 0.2);
    ctx.fillStyle = sheen;
    ctx.fill();

    const scale = (size * 0.46) / 24;
    ctx.save();
    ctx.translate(size / 2 - 12 * scale, size / 2 - 12 * scale);
    ctx.scale(scale, scale);
    ctx.lineWidth = 1.9;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = tone;
    ctx.shadowColor = tone;
    ctx.shadowBlur = 6;
    strokeGlyph(ctx, TOOL_GLYPHS[icon]);
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(255,255,255,0.85)";
    ctx.lineWidth = 0.7;
    strokeGlyph(ctx, TOOL_GLYPHS[icon]);
    ctx.restore();
  }, 256);
}

function paintDot() {
  return makeCanvasTexture((ctx, size) => {
    const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.25, "rgba(255,255,255,0.5)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
  }, 64);
}

// Scratch objects for the per-frame maths. This module only runs in the
// browser and there is one scene, so sharing them is safe.
const TILE_AT: THREE.Vector3[] = [];
const POINT = new THREE.Vector3();
const ORIGIN = new THREE.Vector3();
const FACE = new THREE.Quaternion();

type Parts = {
  core: THREE.Group | null;
  shell: THREE.LineSegments | null;
  heart: THREE.Group | null;
  pulse: THREE.Mesh | null;
  tiles: (THREE.Mesh | null)[];
  links: THREE.LineSegments | null;
  sparks: THREE.Points | null;
  dust: THREE.Points | null;
};

/** Where tile `i` of `n` sits on the orbit at time `t`, in the orbit's own plane. */
function tileAt(t: number, i: number, n: number, out: THREE.Vector3) {
  const a = t * 0.14 + (i / n) * Math.PI * 2;
  return out.set(Math.cos(a) * RADIUS, Math.sin(t * 1.1 + i * 1.7) * 0.12, Math.sin(a) * RADIUS);
}

/**
 * Put every moving part where it belongs at time `t` (seconds). `face` turns
 * the tiles to the camera; `hovered` is the tile under the pointer, which
 * grows toward its hover size each frame, or at once with `snap`.
 */
function pose(t: number, parts: Parts, face: THREE.Quaternion | null, hovered: number, snap = false) {
  const n = parts.tiles.length;
  while (TILE_AT.length < n) TILE_AT.push(new THREE.Vector3());
  parts.tiles.forEach((tile, i) => {
    tileAt(t, i, n, TILE_AT[i]);
    if (!tile) return;
    tile.position.copy(TILE_AT[i]);
    if (face) tile.quaternion.copy(face);
    // Tiles at the back are dimmer, so the ring reads as a ring.
    const depth = (TILE_AT[i].z / RADIUS + 1) / 2;
    const material = tile.material as THREE.MeshBasicMaterial;
    material.opacity = i === hovered ? 1 : 0.42 + depth * 0.58;
    const target = i === hovered ? 1.22 : 1;
    tile.scale.setScalar(snap ? target : tile.scale.x + (target - tile.scale.x) * 0.18);
  });

  // A faint line from the core to every tile.
  const links = parts.links?.geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
  if (links) {
    for (let i = 0; i < n; i++) {
      POINT.copy(TILE_AT[i]).multiplyScalar(0.18);
      links.setXYZ(i * 2, POINT.x, POINT.y, POINT.z);
      POINT.copy(TILE_AT[i]).multiplyScalar(0.86);
      links.setXYZ(i * 2 + 1, POINT.x, POINT.y, POINT.z);
    }
    links.needsUpdate = true;
  }

  // Sparks: a prompt runs from a tile into the core, an answer runs back out.
  const sparks = parts.sparks?.geometry.getAttribute("position") as THREE.BufferAttribute | undefined;
  if (sparks && n > 0) {
    for (let j = 0; j < SPARKS; j++) {
      const k = (t * 0.32 + j * 0.161) % 1;
      const from = TILE_AT[(j * 3) % n];
      if (j % 2 === 0) POINT.lerpVectors(from, ORIGIN, k);
      else POINT.lerpVectors(ORIGIN, from, k);
      POINT.y += Math.sin(k * Math.PI) * 0.35;
      sparks.setXYZ(j, POINT.x, POINT.y, POINT.z);
    }
    sparks.needsUpdate = true;
  }

  if (parts.core) {
    parts.core.rotation.y = t * 0.22;
    parts.core.rotation.x = Math.sin(t * 0.13) * 0.3;
  }
  if (parts.shell) {
    parts.shell.rotation.y = -t * 0.08;
    parts.shell.rotation.z = t * 0.05;
  }
  parts.heart?.scale.setScalar(1 + Math.sin(t * 2.2) * 0.09);
  if (parts.dust) parts.dust.rotation.y = t * 0.015;

  // A ring that spreads out along the orbit every few seconds.
  if (parts.pulse) {
    const k = (t % 4) / 4;
    parts.pulse.scale.setScalar(0.5 + k * 3.2);
    (parts.pulse.material as THREE.MeshBasicMaterial).opacity = (1 - k) * 0.3;
  }
}

function Glow({ map, color, scale, opacity = 0.9 }: { map: THREE.Texture; color: string; scale: number; opacity?: number }) {
  return (
    <sprite scale={scale} renderOrder={10}>
      <spriteMaterial
        map={map}
        color={color}
        transparent
        opacity={opacity}
        depthWrite={false}
        depthTest={false}
        blending={THREE.AdditiveBlending}
      />
    </sprite>
  );
}

function Scene({
  tools,
  animate,
  hovered,
  onHover,
  onOpen,
}: {
  tools: SceneTool[];
  animate: boolean;
  hovered: number;
  onHover: (i: number | null) => void;
  onOpen: (href: string) => void;
}) {
  const camera = useThree((s) => s.camera);
  const invalidate = useThree((s) => s.invalidate);
  const root = useRef<THREE.Group>(null);
  const orbit = useRef<THREE.Group>(null);
  const core = useRef<THREE.Group>(null);
  const shell = useRef<THREE.LineSegments>(null);
  const heart = useRef<THREE.Group>(null);
  const pulse = useRef<THREE.Mesh>(null);
  const tiles = useRef<(THREE.Mesh | null)[]>([]);
  const links = useRef<THREE.LineSegments>(null);
  const sparks = useRef<THREE.Points>(null);
  const dust = useRef<THREE.Points>(null);
  const clock = useRef(START_AT);

  const dot = useMemo(() => paintDot(), []);
  const tileTextures = useMemo(() => tools.map((tool) => paintTile(tool.icon)), [tools]);

  const geometry = useMemo(() => {
    const coreEdges = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1.05, 1));
    const shellEdges = new THREE.EdgesGeometry(new THREE.IcosahedronGeometry(1.65, 0));
    const ring = new THREE.BufferGeometry().setFromPoints(
      Array.from({ length: 129 }, (_, i) => {
        const a = (i / 128) * Math.PI * 2;
        return new THREE.Vector3(Math.cos(a) * RADIUS, 0, Math.sin(a) * RADIUS);
      })
    );
    const linkLines = new THREE.BufferGeometry();
    linkLines.setAttribute("position", new THREE.BufferAttribute(new Float32Array(tools.length * 6), 3));

    const sparkPoints = new THREE.BufferGeometry();
    sparkPoints.setAttribute("position", new THREE.BufferAttribute(new Float32Array(SPARKS * 3), 3));
    // Prompts going in are cyan, answers coming out pink.
    const sparkColours = new Float32Array(SPARKS * 3);
    const cyan = new THREE.Color("#67e8f9");
    const pink = new THREE.Color("#f9a8d4");
    for (let j = 0; j < SPARKS; j++) (j % 2 === 0 ? cyan : pink).toArray(sparkColours, j * 3);
    sparkPoints.setAttribute("color", new THREE.BufferAttribute(sparkColours, 3));

    // A fixed scatter (no Math.random), so every visit looks the same.
    const dustAt = new Float32Array(DUST * 3);
    let seed = 11;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    for (let i = 0; i < DUST; i++) {
      const r = 3.6 + rand() * 4.2;
      const theta = rand() * Math.PI * 2;
      const phi = Math.acos(2 * rand() - 1);
      dustAt.set([r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi) * 0.7, r * Math.sin(phi) * Math.sin(theta)], i * 3);
    }
    const dustPoints = new THREE.BufferGeometry();
    dustPoints.setAttribute("position", new THREE.BufferAttribute(dustAt, 3));

    return { coreEdges, shellEdges, ring, linkLines, sparkPoints, dustPoints };
  }, [tools.length]);

  useEffect(
    () => () => {
      dot.dispose();
      tileTextures.forEach((t) => t.dispose());
      Object.values(geometry).forEach((g) => g.dispose());
    },
    [dot, tileTextures, geometry]
  );

  const parts = (): Parts => ({
    core: core.current,
    shell: shell.current,
    heart: heart.current,
    pulse: pulse.current,
    tiles: tiles.current.slice(0, tools.length),
    links: links.current,
    sparks: sparks.current,
    dust: dust.current,
  });

  /** The rotation that turns a tile in the orbit group to face the camera. */
  const facing = () => {
    const group = orbit.current;
    if (!group) return null;
    group.updateWorldMatrix(true, false);
    return group.getWorldQuaternion(FACE).invert().multiply(camera.quaternion);
  };

  // Something to look at before the first animated frame, and the whole
  // picture for people who asked for reduced motion.
  useEffect(() => {
    pose(clock.current, parts(), facing(), hovered, !animate);
    invalidate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hovered]);

  useFrame((state, delta) => {
    // The orbit slows right down while a tile is under the pointer, so it
    // stays put long enough to click.
    if (animate) clock.current += Math.min(delta, 0.1) * (hovered >= 0 ? 0.15 : 1);
    const group = root.current;
    if (group) {
      const ease = 1 - Math.exp(-delta * 3);
      const targetY = animate ? state.pointer.x * 0.28 : 0;
      const targetX = animate ? -state.pointer.y * 0.16 : 0;
      group.rotation.y += (targetY - group.rotation.y) * ease;
      group.rotation.x += (targetX - group.rotation.x) * ease;
    }
    pose(clock.current, parts(), facing(), hovered);
  });

  return (
    <group ref={root}>
      <ambientLight intensity={0.55} />
      <pointLight position={[4, 3, 5]} intensity={70} color={VIOLET} />
      <pointLight position={[-5, -2, 3]} intensity={45} color="#22d3ee" />

      {/* The model: a faceted body in a wire cage, with a bright heart. */}
      <group ref={core}>
        <mesh>
          <icosahedronGeometry args={[1, 1]} />
          <meshStandardMaterial
            color="#1e1b4b"
            emissive="#312e81"
            emissiveIntensity={0.5}
            metalness={0.6}
            roughness={0.25}
            flatShading
            transparent
            opacity={0.5}
            depthWrite={false}
          />
        </mesh>
        <lineSegments geometry={geometry.coreEdges}>
          <lineBasicMaterial color={VIOLET} transparent opacity={0.6} />
        </lineSegments>
        <group ref={heart}>
          <mesh>
            <sphereGeometry args={[0.26, 24, 24]} />
            <meshBasicMaterial color="#e0e7ff" />
          </mesh>
          <Glow map={dot} color={INDIGO} scale={2.6} />
          <Glow map={dot} color="#f472b6" scale={1.4} opacity={0.55} />
        </group>
      </group>
      <lineSegments ref={shell} geometry={geometry.shellEdges}>
        <lineBasicMaterial color="#ffffff" transparent opacity={0.09} />
      </lineSegments>

      <group ref={orbit} rotation={[TILT, 0, 0]}>
        <lineLoop geometry={geometry.ring}>
          <lineBasicMaterial color={VIOLET} transparent opacity={0.16} />
        </lineLoop>
        <mesh ref={pulse} rotation={[-Math.PI / 2, 0, 0]}>
          <ringGeometry args={[0.98, 1, 128]} />
          <meshBasicMaterial
            color={VIOLET}
            transparent
            opacity={0}
            side={THREE.DoubleSide}
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </mesh>
        <lineSegments ref={links} geometry={geometry.linkLines} frustumCulled={false}>
          <lineBasicMaterial color="#818cf8" transparent opacity={0.13} depthWrite={false} />
        </lineSegments>
        <points ref={sparks} geometry={geometry.sparkPoints} frustumCulled={false}>
          <pointsMaterial
            map={dot}
            vertexColors
            size={0.2}
            sizeAttenuation
            transparent
            depthWrite={false}
            blending={THREE.AdditiveBlending}
          />
        </points>

        {tools.map((tool, i) => (
          <mesh
            key={tool.href}
            ref={(m) => {
              tiles.current[i] = m;
            }}
            onPointerOver={(e) => {
              e.stopPropagation();
              onHover(i);
              document.body.style.cursor = "pointer";
            }}
            onPointerOut={() => {
              onHover(null);
              document.body.style.cursor = "";
            }}
            onClick={(e) => {
              e.stopPropagation();
              document.body.style.cursor = "";
              onOpen(tool.href);
            }}
          >
            <planeGeometry args={[TILE, TILE]} />
            <meshBasicMaterial map={tileTextures[i]} transparent depthWrite={false} toneMapped={false} />
          </mesh>
        ))}
      </group>

      <points ref={dust} geometry={geometry.dustPoints}>
        <pointsMaterial
          map={dot}
          color="#c7d2fe"
          size={0.05}
          sizeAttenuation
          transparent
          opacity={0.5}
          depthWrite={false}
        />
      </points>
    </group>
  );
}

/**
 * Pull the camera back far enough that the ring and its tiles stay inside
 * the frame: further for a square or tall box than for a wide one.
 */
function Rig() {
  const camera = useThree((s) => s.camera);
  const aspect = useThree((s) => s.size.width / Math.max(1, s.size.height));
  const invalidate = useThree((s) => s.invalidate);
  useEffect(() => {
    camera.position.set(0, 0.9, aspect < 0.9 ? 14.5 : aspect < 1.3 ? 11.4 : 9.6);
    camera.lookAt(0, 0, 0);
    invalidate();
  }, [camera, aspect, invalidate]);
  return null;
}

export default function HeroScene({
  tools,
  animate,
  hovered,
  onHover,
  onOpen,
}: {
  tools: SceneTool[];
  animate: boolean;
  hovered: number;
  onHover: (i: number | null) => void;
  onOpen: (href: string) => void;
}) {
  // Clear the pointer cursor if the scene goes away under it.
  useEffect(() => () => void (document.body.style.cursor = ""), []);
  return (
    <Canvas
      dpr={[1, 1.75]}
      camera={{ fov: 36, near: 0.1, far: 60, position: [0, 0.9, 11] }}
      gl={{ antialias: true, alpha: true }}
      // With animation off (reduced motion, or scrolled out of view) nothing
      // is drawn again until something changes.
      frameloop={animate ? "always" : "demand"}
      style={{ position: "absolute", inset: 0 }}
    >
      <Rig />
      <Scene tools={tools} animate={animate} hovered={hovered} onHover={onHover} onOpen={onOpen} />
    </Canvas>
  );
}
