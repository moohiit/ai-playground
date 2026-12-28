import { ImageResponse } from "next/og";

// The card shown when a link to the site is shared (LinkedIn, WhatsApp, X).
// Rendered once at build time into a 1200×630 PNG.
export const alt =
  "AI Playground: ten GenAI tools in one Next.js app, plus Splitzy, an AI expense tracker";
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

const TOOLS = [
  "Resume matcher",
  "Text to SQL",
  "PDF chat with citations",
  "YouTube Q&A",
  "Repo explainer",
  "Content generator",
  "Web agent",
  "Voice assistant",
  "Eval harness",
  "Splitzy expense tracker",
];

export default function OpengraphImage() {
  return new ImageResponse(
    (
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          padding: "64px 72px",
          backgroundColor: "#09090b",
          backgroundImage:
            "radial-gradient(circle at 15% 0%, rgba(79,70,229,0.35), transparent 45%), radial-gradient(circle at 95% 100%, rgba(217,70,239,0.25), transparent 45%)",
          color: "#fafafa",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
          <div
            style={{
              width: 88,
              height: 88,
              borderRadius: 20,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              backgroundImage: "linear-gradient(135deg, #4f46e5, #d946ef)",
              fontSize: 40,
              fontWeight: 800,
            }}
          >
            AI
          </div>
          <div style={{ display: "flex", flexDirection: "column" }}>
            <div style={{ fontSize: 68, fontWeight: 800, letterSpacing: -2, lineHeight: 1 }}>
              AI Playground
            </div>
            <div style={{ marginTop: 12, fontSize: 30, color: "#a1a1aa" }}>
              Ten GenAI tools in one Next.js app
            </div>
          </div>
        </div>

        <div style={{ display: "flex", flexWrap: "wrap", gap: 14 }}>
          {TOOLS.map((tool) => (
            <div
              key={tool}
              style={{
                display: "flex",
                padding: "12px 22px",
                borderRadius: 999,
                border: "1px solid #3f3f46",
                backgroundColor: "rgba(24,24,27,0.85)",
                fontSize: 26,
                color: "#e4e4e7",
              }}
            >
              {tool}
            </div>
          ))}
        </div>

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            fontSize: 26,
            color: "#a1a1aa",
          }}
        >
          <div style={{ display: "flex" }}>aiplayground.mohitpatel.org</div>
          <div style={{ display: "flex" }}>Built by Mohit Patel</div>
        </div>
      </div>
    ),
    size
  );
}
