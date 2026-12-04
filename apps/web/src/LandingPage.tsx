export default function LandingPage() {
  return (
    <div className="min-h-full bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-20 border-b border-slate-800/80 bg-slate-950/80 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <a href="/" className="flex items-center gap-2">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-md bg-indigo-500/15 text-sm font-semibold text-indigo-300 ring-1 ring-inset ring-indigo-400/30">
              BR
            </span>
            <span className="text-sm font-semibold tracking-tight text-slate-100">BugReplay</span>
          </a>
          <nav className="flex items-center gap-3 text-sm">
            <a
              href="#how-it-works"
              className="hidden text-slate-300 transition hover:text-white sm:inline"
            >
              How It Works
            </a>
            <a
              href="/dashboard"
              className="rounded-md bg-indigo-500 px-3.5 py-2 text-sm font-medium text-white transition hover:bg-indigo-400"
            >
              Open Dashboard
            </a>
          </nav>
        </div>
      </header>

      <main>
        {/* Hero */}
        <section className="relative overflow-hidden">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(60%_50%_at_50%_0%,rgba(99,102,241,0.18),transparent_70%)]"
          />
          <div className="relative mx-auto max-w-6xl px-6 pb-16 pt-20 sm:pt-24">
            <div className="grid items-center gap-12 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
              <div>
                <p className="text-xs font-medium uppercase tracking-[0.18em] text-indigo-300">
                  Local developer tool
                </p>
                <h1 className="mt-4 text-4xl font-semibold tracking-tight text-white sm:text-5xl">
                  Reproduce Bugs. Faster.
                </h1>
                <p className="mt-5 max-w-xl text-base leading-7 text-slate-300 sm:text-lg">
                  BugReplay captures browser interactions, errors, failed requests, and
                  screenshots — then turns them into actionable bug reports and automated
                  Playwright replays.
                </p>
                <div className="mt-8 flex flex-wrap items-center gap-3">
                  <a
                    href="/dashboard"
                    className="rounded-md bg-indigo-500 px-5 py-2.5 text-sm font-medium text-white shadow-sm transition hover:bg-indigo-400"
                  >
                    Open Dashboard
                  </a>
                  <a
                    href="#how-it-works"
                    className="rounded-md border border-slate-700 bg-slate-900/60 px-5 py-2.5 text-sm font-medium text-slate-200 transition hover:border-slate-500 hover:text-white"
                  >
                    How It Works
                  </a>
                </div>
                <p className="mt-6 text-xs text-slate-500">
                  Runs entirely on your machine. No accounts, cloud services, or paid APIs.
                </p>
              </div>
              <div className="relative">
                <div className="overflow-hidden rounded-xl border border-slate-800 bg-slate-900 shadow-2xl shadow-black/40">
                  <div className="flex items-center gap-1.5 border-b border-slate-800 px-4 py-2.5">
                    <span className="h-2.5 w-2.5 rounded-full bg-slate-700" />
                    <span className="h-2.5 w-2.5 rounded-full bg-slate-700" />
                    <span className="h-2.5 w-2.5 rounded-full bg-slate-700" />
                    <span className="ml-3 text-[11px] text-slate-500">127.0.0.1:5173</span>
                  </div>
                  <img
                    src="/dashboard.png"
                    alt="BugReplay dashboard showing a recorded session timeline, generated bug report, and replay results"
                    className="block h-auto w-full"
                    loading="lazy"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Problem and Solution */}
        <section className="border-t border-slate-800/80">
          <div className="mx-auto max-w-6xl px-6 py-20">
            <div className="max-w-2xl">
              <h2 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                The debugging problem
              </h2>
              <p className="mt-3 text-sm leading-6 text-slate-400">
                Bugs are hard to reproduce because the context that caused them disappears the
                moment they happen.
              </p>
            </div>
            <div className="mt-10 grid gap-6 md:grid-cols-2">
              <div className="rounded-xl border border-slate-800 bg-slate-900/40 p-6">
                <h3 className="text-sm font-semibold text-slate-200">What goes wrong</h3>
                <ul className="mt-4 space-y-3 text-sm text-slate-400">
                  <li>Bugs are difficult to reproduce from a description alone.</li>
                  <li>Important browser context — clicks, input, navigation, errors — gets lost.</li>
                  <li>Manual debugging takes time and depends on whoever reported the bug.</li>
                </ul>
              </div>
              <div className="rounded-xl border border-indigo-500/20 bg-indigo-500/[0.04] p-6">
                <h3 className="text-sm font-semibold text-indigo-200">How BugReplay helps</h3>
                <ul className="mt-4 space-y-3 text-sm text-slate-300">
                  <li>Captures interactions, errors, failed requests, and screenshots as they happen.</li>
                  <li>Organizes everything into an ordered, inspectable event timeline.</li>
                  <li>Generates a structured bug report and an automated Playwright replay.</li>
                </ul>
              </div>
            </div>
          </div>
        </section>

        {/* How It Works */}
        <section id="how-it-works" className="border-t border-slate-800/80 bg-slate-900/20">
          <div className="mx-auto max-w-6xl px-6 py-20">
            <div className="max-w-2xl">
              <h2 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                How it works
              </h2>
              <p className="mt-3 text-sm leading-6 text-slate-400">
                Three steps from a recorded session to a reproducible test.
              </p>
            </div>
            <div className="mt-10 grid gap-6 md:grid-cols-3">
              {[
                {
                  n: "01",
                  title: "Record",
                  body: "Capture browser interactions, errors, failed requests, and screenshots with the Chrome extension.",
                },
                {
                  n: "02",
                  title: "Analyze",
                  body: "Review the event timeline and generate a structured, deterministic bug report.",
                },
                {
                  n: "03",
                  title: "Replay",
                  body: "Generate and execute Playwright tests to reproduce the recorded behavior.",
                },
              ].map((step) => (
                <div key={step.n} className="rounded-xl border border-slate-800 bg-slate-950/60 p-6">
                  <div className="text-xs font-medium text-indigo-300">{step.n}</div>
                  <h3 className="mt-3 text-lg font-semibold text-white">{step.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-slate-400">{step.body}</p>
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Key Features */}
        <section className="border-t border-slate-800/80">
          <div className="mx-auto max-w-6xl px-6 py-20">
            <div className="max-w-2xl">
              <h2 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                Key features
              </h2>
              <p className="mt-3 text-sm leading-6 text-slate-400">
                Capabilities implemented in the current build.
              </p>
            </div>
            <div className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {[
                "Browser Session Recording",
                "Event Timeline",
                "Screenshot Capture",
                "Error and Failed Request Detection",
                "Deterministic Bug Reports",
                "Playwright Test Generation and Replay",
              ].map((feature) => (
                <div
                  key={feature}
                  className="rounded-lg border border-slate-800 bg-slate-900/30 px-5 py-4 text-sm font-medium text-slate-200"
                >
                  {feature}
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Technology Stack */}
        <section className="border-t border-slate-800/80 bg-slate-900/20">
          <div className="mx-auto max-w-6xl px-6 py-20">
            <div className="max-w-2xl">
              <h2 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                Technology stack
              </h2>
            </div>
            <div className="mt-8 flex flex-wrap gap-2">
              {["React", "TypeScript", "Node.js", "SQLite", "Chrome Extension", "Playwright"].map(
                (tech) => (
                  <span
                    key={tech}
                    className="rounded-md border border-slate-700 bg-slate-950/60 px-3 py-1.5 text-xs font-medium text-slate-300"
                  >
                    {tech}
                  </span>
                ),
              )}
            </div>
          </div>
        </section>

        {/* Getting Started */}
        <section className="border-t border-slate-800/80">
          <div className="mx-auto max-w-6xl px-6 py-20">
            <div className="max-w-2xl">
              <h2 className="text-2xl font-semibold tracking-tight text-white sm:text-3xl">
                Getting started
              </h2>
            </div>
            <ol className="mt-8 space-y-4">
              {[
                "Extract the project ZIP.",
                "Run start.cmd.",
                "Load the unpacked extension from apps/extension/dist in Chrome or Edge.",
                "Open the dashboard.",
              ].map((step, index) => (
                <li key={step} className="flex gap-4">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-slate-700 bg-slate-900 text-xs font-medium text-slate-300">
                    {index + 1}
                  </span>
                  <span className="pt-0.5 text-sm text-slate-300">{step}</span>
                </li>
              ))}
            </ol>
            <div className="mt-8">
              <a
                href="/dashboard"
                className="inline-flex rounded-md bg-indigo-500 px-5 py-2.5 text-sm font-medium text-white transition hover:bg-indigo-400"
              >
                Open Dashboard
              </a>
            </div>
          </div>
        </section>
      </main>

      <footer className="border-t border-slate-800/80">
        <div className="mx-auto flex max-w-6xl flex-col gap-6 px-6 py-10 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="text-sm font-semibold text-slate-200">BugReplay</p>
            <p className="mt-1 text-xs text-slate-500">
              Record browser sessions, generate bug reports, and replay them with Playwright.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 text-xs text-slate-500">
            <span>React · TypeScript · Node.js · SQLite · Chrome Extension · Playwright</span>
            <a href="/dashboard" className="text-slate-300 transition hover:text-white">
              Dashboard
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
}