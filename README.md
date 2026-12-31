# AI Playground

Ten small GenAI tools in one Next.js app, plus Splitzy, an AI expense tracker that is also an Android app on Google Play.

**Live:** https://aiplayground.mohitpatel.org · **Android app:** [Splitzy on Google Play](https://play.google.com/store/apps/details?id=com.moohiit.expensetracker)

**Try it without signing up:** open the site, choose **Try the demo** on the sign-in screen and you get a private account with sample data. It is deleted after 24 hours.

| The home page | Splitzy: this month | Splitzy: a group trip |
|---|---|---|
| ![The home page: the ten tools as tiles orbiting a glowing core](docs/screenshots/home.jpg) | ![Splitzy dashboard with this month's spending](docs/screenshots/splitzy-dashboard.jpg) | ![A group showing who owes whom](docs/screenshots/splitzy-group.jpg) |

The Splitzy pictures show the demo account's sample data.

## What is in it

| Tool | What it does | How |
|---|---|---|
| **Splitzy (expense tracker)** | Personal and group expenses, receipt scanning, bill splitting, budgets, goals and a spending coach | Gemini vision and structured output, on the web and in an Expo app |
| **Resume ↔ JD Matcher** | Upload a resume and a job description; get a match score, skill gaps and rewritten bullets | PDF text extraction, structured JSON output |
| **Natural Language → SQL** | Describe a query in English; get SQL, an explanation and the result on sample data | SQL is run in a throwaway in-memory SQLite database |
| **PDF Chat** | Ask questions about an uploaded PDF; answers cite the pages they come from | Embeddings and MongoDB Atlas Vector Search |
| **YouTube Video Q&A** | Ask questions about a video; answers link to the moment in the video | Transcript chunks, embeddings and vector search |
| **AI Content Generator** | Turn a brief into a streamed blog post with an editable outline and social blurbs | Streaming responses |
| **GitHub Repo Explainer** | Point it at a public repository; get a plain-English tour of its structure | GitHub API and structured output |
| **Web Scraping Agent** | Give it a page and describe the data you want; get structured JSON | Page fetch, cleaning and schema-constrained extraction |
| **Voice Assistant** | Talk to an assistant in the browser | The browser's speech recognition and speech synthesis around a Gemini chat |
| **LLM Eval Harness** | Runs test suites against the other tools and scores each output | LLM-as-judge with a pass rate per run |

### Splitzy

Splitzy is the largest part of the project and has its own client: an Expo (React Native) app that talks to the same API as the website.

- Scan a receipt or a payment screenshot and get the amount, date, category and line items
- Add an expense by typing or saying it ("coffee 120 yesterday")
- Split a group bill equally, by shares, by exact amounts, by percentage or by receipt item, with guests who have no account
- See who owes whom and settle up
- Budgets, savings goals, recurring bills, accounts and transfers
- A coach that answers questions about your own spending
- Push notifications on the web and in the app, CSV and PDF export

## How it is built

- **Next.js 16 (App Router, Turbopack), React 19, TypeScript, Tailwind CSS.** The pages and the API live in one project and deploy together on Vercel.
- **One module per tool.** Each tool's logic sits in `modules/<name>/` (prompts, schemas, service). The route handlers in `app/api/projects/<name>/` only check input and call the module.
- **MongoDB Atlas** through Mongoose for users and data, with **Atlas Vector Search** for the two retrieval tools.
- **Google Gemini** for text, vision and embeddings, called through one wrapper (`lib/llm.ts`).
- **Expo SDK 58 / React Native 0.88** for the Splitzy app in `mobile/`.
- Cloudinary for images, Resend for email, Web Push for browser notifications.
- **The home page's 3D scene** is three.js through React Three Fiber 9: the ten tools as tiles orbiting a model core, each tile opening its tool. It loads after the page, only where WebGL works, pauses off screen and holds still for reduced motion; a flat picture stands in otherwise. Motion animates the cards, and Lucide supplies the icons.

### Running on a free tier

The whole thing runs on free plans, so the code is written to stay inside them:

- **Model fallback.** The free tier counts requests per model per day, so when a Gemini model is busy or its daily quota is used up, the wrapper retries and then moves to the next model (2.5 Flash-Lite, then 3.5 Flash Lite, then 2.5 Flash). A model that is out for the day is skipped for 30 minutes.
- **An optional second provider.** Set `FALLBACK_LLM_API_KEY` and `FALLBACK_LLM_MODEL` (and `FALLBACK_LLM_BASE_URL` for anything but Groq) and the text tools try any OpenAI-compatible endpoint, such as Groq, OpenRouter or Cloudflare Workers AI, once every Gemini model is out. Answers come back in the same shape. Receipt scans, embeddings and Splitzy stay on Gemini only.
- **Per-user monthly limits** for every tool (`lib/limits.ts`), and a per-client rate limit on each AI route.
- **Input validation** with Zod on every route, and structured (schema-constrained) model output wherever a tool needs data and not prose.
- **Sessions that can be revoked.** Tokens carry a version number, so a password change signs every other device out.

## Run it locally

You need Node.js 20.19 or newer (22 is what CI uses), a MongoDB database (a free Atlas cluster works) and a Gemini API key.

```bash
git clone https://github.com/moohiit/ai-playground.git
cd ai-playground
npm install
cp .env.example .env.local   # then fill in the values
npm run dev                  # http://localhost:3000
```

`.env.example` explains every variable. Only `MONGODB_URI`, `GEMINI_API_KEY` and `JWT_SECRET` are required to start; the others switch on email, image uploads, push notifications and the scheduled jobs.

PDF Chat and YouTube Q&A each need an Atlas Vector Search index. Create them once in the Atlas console (Search → Create index → Vector Search, JSON editor), both on the field `embedding` with 768 dimensions and cosine similarity:

| Collection | Index name | Filter fields |
|---|---|---|
| `pdfchunks` | `pdf_chunks_vector_index` | `userId`, `documentId` |
| `youtubechunks` | `yt_chunks_vector_index` | `userId`, `videoId` |

The other eight tools work without them.

```bash
npm run typecheck            # TypeScript
npm run lint                 # ESLint with the Next.js rules
npm test                     # split maths, request schemas, AI fallback order, check-in time zones
npm run build                # production build
```

GitHub Actions runs the typecheck, the tests and the build, and the app's typecheck, on every push and pull request (`.github/workflows/ci.yml`).

### The Splitzy app

```bash
cd mobile
npm install
EXPO_PUBLIC_API_URL=http://<your-computer>:3000 npx expo start
```

Open it in Expo Go on a phone on the same network. `mobile/README.md` has the details.

## Project layout

```
app/                 pages and API route handlers
  api/projects/      one folder of routes per tool
  projects/          one page per tool
modules/             each tool's logic (prompts, schemas, service)
lib/                 shared code: database, auth, Gemini wrapper, limits
models/              shared Mongoose models
components/home/     the home page's 3D scene and its fallback
tests/               unit tests (npm test)
mobile/              the Splitzy app (Expo)
docs/PLAN.md         the plan the project started from
```

## More projects

- [PrivateChat](https://github.com/moohiit/PrivateChat): one-to-one chat encrypted in the browser; the servers relay only ciphertext · [live demo](https://chat.mohitpatel.org/demo)
- [ShopEase](https://github.com/moohiit/e-com-shop): multi-vendor marketplace with one-click shopper, seller and admin demos · [live](https://shopease.mohitpatel.org)
- [SastaGram](https://github.com/moohiit/sastagram): social app with stories, polls and real-time chat · [live](https://sastagram.mohitpatel.org)
- [Portfolio](https://github.com/moohiit/portfolio): every project above with its build story · [mohitpatel.org](https://mohitpatel.org)

## About

Built by [Mohit Patel](https://mohitpatel.org). The privacy policy for Splitzy is at [/privacy](https://aiplayground.mohitpatel.org/privacy).
