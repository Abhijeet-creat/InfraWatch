import { Activity, ArrowRight, LockKeyhole, Monitor, ShieldCheck } from "lucide-react";
import "./PublicExperience.css";

export default function LandingScreen({ onExploreDemo, onAdminLogin }) {
  return (
    <main className="public-landing">
      <nav className="public-nav">
        <div className="public-brand">
          <span className="public-brand-icon"><Activity size={22} /></span>
          <span>InfraWatch</span>
        </div>
        <span className="public-nav-label">INFRASTRUCTURE OBSERVABILITY</span>
      </nav>

      <section className="landing-hero">
        <div className="landing-copy">
          <div className="landing-eyebrow">
            <span className="landing-live-dot" />
            SYSTEM VISIBILITY, SIMPLIFIED
          </div>

          <h1>
            Know your systems.
            <br />
            <span>Before they fail.</span>
          </h1>

          <p className="landing-description">
            Monitor infrastructure health, understand performance trends,
            and identify issues from one unified monitoring workspace.
          </p>

          <div className="landing-actions">
            <button className="landing-primary" onClick={onExploreDemo}>
              Explore Live Demo <ArrowRight size={17} />
            </button>
            <button className="landing-secondary" onClick={onAdminLogin}>
              <LockKeyhole size={16} /> Admin Login
            </button>
          </div>

          <div className="landing-trust">
            <ShieldCheck size={17} />
            <span>Demo is public, read-only and uses fixed sample data.</span>
          </div>
        </div>

        <div className="landing-preview">
          <div className="preview-topbar">
            <div className="preview-window-dots"><i /><i /><i /></div>
            <span>INFRAWATCH / OVERVIEW</span>
            <span className="preview-status">● SAMPLE</span>
          </div>

          <div className="preview-content">
            <div className="preview-heading">
              <div>
                <span>MONITORING OVERVIEW</span>
                <h3>System health</h3>
              </div>
              <span className="preview-health">● HEALTHY</span>
            </div>

            <div className="preview-metrics">
              <div className="preview-metric">
                <span>CPU USAGE</span>
                <strong>42.6<small>%</small></strong>
                <div className="preview-track"><i style={{ width: "42.6%" }} /></div>
              </div>
              <div className="preview-metric">
                <span>MEMORY</span>
                <strong>67.2<small>%</small></strong>
                <div className="preview-track"><i style={{ width: "67.2%" }} /></div>
              </div>
              <div className="preview-metric">
                <span>DISK USAGE</span>
                <strong>58.4<small>%</small></strong>
                <div className="preview-track"><i style={{ width: "58.4%" }} /></div>
              </div>
            </div>

            <div className="preview-chart">
              <div className="preview-chart-title">
                <span>PERFORMANCE HISTORY</span>
                <span>LAST 12 HOURS</span>
              </div>
              <svg viewBox="0 0 520 125" role="img" aria-label="Illustrative performance trend">
                <path d="M0 95 H520 M0 62 H520 M0 29 H520" stroke="#e9e2d6" strokeDasharray="4 5" fill="none" />
                <path d="M0 83 L45 72 L90 78 L135 48 L180 57 L225 39 L270 54 L315 32 L360 45 L405 27 L450 40 L520 19 L520 125 L0 125 Z" fill="#71865e" opacity=".10" />
                <path d="M0 83 L45 72 L90 78 L135 48 L180 57 L225 39 L270 54 L315 32 L360 45 L405 27 L450 40 L520 19" stroke="#71865e" strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </div>

            <div className="preview-bottom">
              <span><i className="preview-dot-green" /> Monitoring overview</span>
              <span><Monitor size={13} /> Illustrative preview</span>
            </div>
          </div>
        </div>
      </section>

      <section className="landing-features">
        <div>
          <span className="feature-number">01</span>
          <h3>Real-time visibility</h3>
          <p>Understand CPU, memory, disk and network performance.</p>
        </div>
        <div>
          <span className="feature-number">02</span>
          <h3>Actionable alerts</h3>
          <p>Identify warning conditions and critical system issues.</p>
        </div>
        <div>
          <span className="feature-number">03</span>
          <h3>One monitoring space</h3>
          <p>Explore system health, analytics and historical trends.</p>
        </div>
      </section>

      <footer className="public-footer">
        <span>InfraWatch · Infrastructure Monitoring & Reliability Platform</span>
        <span>Built for visibility. Designed for reliability.</span>
      </footer>
    </main>
  );
}
