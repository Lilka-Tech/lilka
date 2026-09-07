import wordmark from '@brand/logo-wordmark.jpeg';
import { motion, useInView, useReducedMotion } from 'framer-motion';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { getWebsiteConfig } from './config';
import './landing.css';
import { landingMedia } from './landing-media';

const docs = 'https://github.com/Lilka-Tech/lilka#readme';
const ease = [0.16, 1, 0.3, 1] as const;
function Reveal({ children, className = '', id }: { children: ReactNode; className?: string; id?: string }) {
  const ref = useRef<HTMLElement>(null);
  const visible = useInView(ref, { margin: '-15% 0px', once: true });
  const reduced = useReducedMotion();
  return (
    <motion.section
      ref={ref}
      id={id}
      className={className}
      initial={false}
      animate={{
        opacity: visible || reduced ? 1 : 0,
        y: visible || reduced ? 0 : 24,
      }}
      transition={{ duration: reduced ? 0 : 0.6, ease }}
    >
      {children}
    </motion.section>
  );
}
function Capture({ slug, label, hero = false }: { slug: string; label: string; hero?: boolean }) {
  const reduced = useReducedMotion();
  const [failed, setFailed] = useState(false);
  const [paused, setPaused] = useState(false);
  const ref = useRef<HTMLVideoElement>(null);
  const visible = useInView(ref, { margin: '100px 0px' });
  const media = landingMedia.find((item) => item.slug === slug);
  useEffect(() => {
    const video = ref.current;
    if (!video) return;
    if (!visible || paused || reduced) video.pause();
    else void video.play().catch(() => {});
  }, [visible, paused, reduced]);
  if (!media) throw new Error(`Unknown motion asset: ${slug}`);
  return (
    <motion.figure
      className={`landing-capture${hero ? ' landing-capture-hero' : ''}`}
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: reduced ? 0 : hero ? 0.8 : 0 }}
    >
      <div className="landing-media-stage">
        {failed || reduced ? (
          <picture>
            <source srcSet={`/assets/motion/${slug}.webp`} type="image/webp" />
            <img src={`/assets/motion/${slug}.png`} alt={label} width={2880} height={1800} />
          </picture>
        ) : (
          <video
            ref={ref}
            autoPlay
            muted
            loop
            playsInline
            preload={hero ? 'auto' : 'none'}
            aria-label={label}
            poster={`/assets/motion/${slug}.webp`}
            onError={() => setFailed(true)}
          >
            <source src={`/assets/motion/${slug}.mp4`} type="video/mp4" />
            <source src={`/assets/motion/${slug}.webm`} type="video/webm" />
            {label}
          </video>
        )}
        {!failed && !reduced && (
          <button className="motion-toggle" type="button" onClick={() => setPaused(!paused)} aria-label={`${paused ? 'Play' : 'Pause'} ${label}`}>
            {paused ? 'Play' : 'Pause'}
          </button>
        )}
      </div>
      <figcaption>Motion illustration · {label}</figcaption>
    </motion.figure>
  );
}
function Diagram({ slug, alt }: { slug: string; alt: string }) {
  return <img className="landing-diagram" src={`/assets/diagrams/${slug}.svg`} alt={alt} loading="lazy" />;
}
function Copy({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="landing-copy">
      <h2>{title}</h2>
      {children}
    </div>
  );
}
export function LandingPage() {
  const downloads = getWebsiteConfig();
  const download = typeof navigator !== 'undefined' && /Win/i.test(navigator.platform) ? downloads.lilkaWindowsDownloadUrl : downloads.lilkaDownloadUrl;
  const cta = (
    <a className="landing-button" href={download}>
      Download Lilka
    </a>
  );
  return (
    <div className="site-shell landing">
      <header className="site-header">
        <nav className="landing-width landing-nav" aria-label="Main navigation">
          <a href="#top" aria-label="Lilka home">
            <img className="brand-wordmark" src={wordmark} alt="Lilka" />
          </a>
          <div>
            <a href="#agencias">Agências</a>
            <a href="#visibility">Visibility</a>
            <a href="#cloud">Cloud</a>
          </div>
          {cta}
        </nav>
      </header>
      <main>
        <section id="top" className="landing-width landing-hero">
          <h1>
            Your agent doesn't need a group chat.
            <br />
            <em>It needs a process.</em>
          </h1>
          <p>Lilka lets you design the exact steps your AI takes — and watch every single one of them happen.</p>
          <div className="landing-actions">
            {cta}
            <a className="landing-link" href="#agencias">
              Watch it think ↓
            </a>
          </div>
          <Capture slug="section-01-hero" label="Dev Task Agência · Collector → Planner → Executor → Reviewer" hero />
        </section>
        <Reveal id="problem" className="landing-width landing-row landing-text-first">
          <Copy title="Right now, your agent is doing whatever it wants.">
            <p>It's renaming your chats. Compressing your context. Rewriting its own memory. All without asking — and without showing you how.</p>
            <p>You didn't sign up for a black box. You signed up for a tool.</p>
          </Copy>
          <Diagram slug="section-02-problem" alt="Your prompt enters a black box; an unexplained result comes out." />
        </Reveal>
        <Reveal id="agencias" className="landing-width landing-row">
          <Capture slug="section-03-agencias" label="Dev Task Agência · context handoff and step re-run" />
          <Copy title="Agência: the process, not the prompt.">
            <p>
              Break any task into steps. Give each step its own agent and explicit context — with independent review when you need it. Re-run a step. Go back.
              Rebuild the sequence.
            </p>
            <p>Once the process is defined, execution stops being the hard part.</p>
            <a className="landing-link" href={docs}>
              See how agências work →
            </a>
          </Copy>
        </Reveal>
        <Reveal id="visibility" className="landing-width landing-row landing-text-first">
          <Copy title="No hidden prompts. No hidden calls. Nothing.">
            <p>Every access to the model is visible — the system prompt, the tools, the MCPs, the skills. If your agent used it, you can see it.</p>
          </Copy>
          <Capture slug="section-04-visibility" label="Model context · prompts, tools, MCPs and skills" />
        </Reveal>
        <Reveal id="permissions" className="landing-width landing-row">
          <Capture slug="section-05-permissions" label="Commit Agent · denied file deletion, allowed git commit" />
          <Copy title="Your commit agent shouldn't be able to delete your database.">
            <p>Give each agent exactly the tools it needs — nothing more. Fine-grained, per-agent permissions, set once and enforced every time.</p>
          </Copy>
        </Reveal>
        <Reveal id="sharing" className="landing-width landing-row landing-text-first">
          <Copy title="Your best agent shouldn't live on one machine.">
            <p>
              Version and share your project harness through git: skills, agents, agências, tools, MCP configuration, commands, conversations and tasks. Your
              team builds on what already works, instead of rebuilding it.
            </p>
            <p>Project memory and personal memory stay separate. Private memory stores and credentials are excluded from shared project snapshots.</p>
          </Copy>
          <Diagram slug="section-06-sharing" alt="Skills, agents, agências, tools, MCPs, commands, conversations and tasks connected to a git branch." />
        </Reveal>
        <Reveal id="cloud" className="landing-width landing-centered">
          <Copy title="Run it local. Scale it when it matters.">
            <p>
              Local, with your own keys or via ACP — same model as Cursor, Claude Code, Codex. When you're ready, move trusted agências to Lilka Cloud and
              trigger them from anywhere: a webhook, an alert, a schedule.
            </p>
            <p>Example: a monitoring alert fires → your agência analyzes it, filters noise, resolves what it can.</p>
            <a className="landing-link" href="mailto:contact@lilka.tech?subject=Lilka%20Cloud">
              Explore Lilka Cloud →
            </a>
          </Copy>
          <Diagram slug="section-07-local-cloud" alt="Local laptop with BYOK and ACP connected to Lilka Cloud: alert to agência to resolved." />
        </Reveal>
        <Reveal id="remotion" className="landing-width landing-row">
          <Capture slug="section-08-remotion" label="Video Editing Agência · seven steps and an output preview" />
          <Copy title="Agências aren't just for developers.">
            <p>
              An editing process can transcribe, analyze, cut, generate assets, mix audio, edit and render — each step handled by a focused agent. This
              illustration shows how the roles fit together; configure the tools and model for your own production workflow.
            </p>
          </Copy>
        </Reveal>
        <Reveal id="download" className="landing-width landing-closing">
          <h2>
            Stop hoping your agent gets it right.
            <br />
            Start telling it exactly what to do.
          </h2>
          {cta}
        </Reveal>
      </main>
      <footer className="landing-width landing-footer">
        <span>© 2026 Lilka</span>
        <a href={docs}>Documentation</a>
        <a href={downloads.lilkaDownloadUrl}>macOS</a>
        <a href={downloads.lilkaWindowsDownloadUrl}>Windows</a>
        <a href="/privacy">Privacy</a>
        <a href="/retention">Data retention</a>
        <a href="/terms">Terms of use</a>
        <a href="/contribute">Contribute</a>
        <a href="/contributors">Contributors</a>
      </footer>
    </div>
  );
}
