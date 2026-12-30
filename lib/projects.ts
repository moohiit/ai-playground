import type { ProjectCardProps } from "@/components/shared/ProjectCard";

export const projects: ProjectCardProps[] = [
  {
    title: "Resume ↔ JD Matcher",
    description:
      "Upload a resume and a job description. Get a match score, skill gaps, and tailored bullet rewrites.",
    tags: ["LLM", "Structured Output", "PDF"],
    href: "/projects/resume-matcher",
    icon: "file-user",
    status: "live",
  },
  {
    title: "Natural Language → SQL",
    description:
      "Describe what you want in plain English. Get valid SQL, an explanation, and safe execution on sample data.",
    tags: ["LLM", "SQL", "Sandbox"],
    href: "/projects/sql-generator",
    icon: "database",
    status: "live",
  },
  {
    title: "Expense Tracker",
    description:
      "Track personal and group expenses, scan receipts with AI, smart splitting, and monthly reports with charts.",
    tags: ["Vision", "Groups", "Reports", "Splitting"],
    href: "/projects/expense-tracker",
    icon: "receipt-text",
    status: "live",
  },
  {
    title: "AI Content Generator",
    description:
      "Turn a short brief into a streamed blog post, with an editable outline, SEO metadata, and ready-to-post social blurbs.",
    tags: ["LLM", "Streaming", "Markdown", "SEO"],
    href: "/projects/content-generator",
    icon: "pen-line",
    status: "live",
  },
  {
    title: "PDF Chat (RAG)",
    description:
      "Upload a PDF and ask grounded questions about it. Answers come with citations to the exact pages they're drawn from.",
    tags: ["RAG", "Embeddings", "Vector Search"],
    href: "/projects/pdf-chat",
    icon: "file-search",
    status: "live",
  },
  {
    title: "YouTube Video Q&A",
    description:
      "Paste a YouTube URL, ask questions about the video. RAG over the transcript with timestamped citations jumping to the exact moment.",
    tags: ["RAG", "Transcripts", "Citations"],
    href: "/projects/youtube-qa",
    icon: "circle-play",
    status: "live",
  },
  {
    title: "GitHub Repo Explainer",
    description:
      "Point it at a public repo. Get a plain-English tour of the architecture, key files, and how data flows through the code.",
    tags: ["Code", "GitHub API", "Structured Output"],
    href: "/projects/repo-explainer",
    icon: "git-fork",
    status: "live",
  },
  {
    title: "Web Scraping Agent",
    description:
      "Give it a page URL and describe the data you want in plain English. It fetches the page and returns clean structured JSON.",
    tags: ["Extraction", "Structured Output", "JSON"],
    href: "/projects/web-agent",
    icon: "globe",
    status: "live",
  },
  {
    title: "Voice Assistant",
    description:
      "Talk to a Gemini-powered assistant in the browser. Your browser turns speech into text, Gemini answers, and the reply is read aloud.",
    tags: ["Voice", "Web Speech API", "TTS"],
    href: "/projects/voice-assistant",
    icon: "mic",
    status: "live",
  },
  {
    title: "LLM Eval Harness",
    description:
      "LLM-as-judge test suites for the other tools: each output is scored against the expected behaviour, with a pass rate per run.",
    tags: ["Evals", "LLM-as-judge", "Quality"],
    href: "/projects/eval-harness",
    icon: "flask-conical",
    status: "live",
  },
];
