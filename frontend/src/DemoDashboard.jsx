import {
  Activity,
  ArrowLeft,
  Cpu,
  HardDrive,
  MemoryStick,
  Network,
  ShieldCheck,
  AlertTriangle,
  CheckCircle,
  Server,
  LockKeyhole
} from "lucide-react";
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend
} from "recharts";
import "./DemoDashboard.css";

const history = [
  { time: "09:00", cpu: 32, memory: 58, disk: 55 },
  { time: "10:00", cpu: 38, memory: 61, disk: 55 },
  { time: "11:00", cpu: 35, memory: 63, disk: 56 },
  { time: "12:00", cpu: 46, memory: 65, disk: 56 },
  { time: "13:00", cpu: 42, memory: 64, disk: 57 },
  { time: "14:00", cpu: 51, memory: 67, disk: 57 },
  { time: "15:00", cpu: 43, memory: 66, disk: 58 },
  { time: "16:00", cpu: 42.6, memory: 67.2, disk: 58.4 }
];

const alerts = [
  { id: "ALT-1042", name: "High CPU Usage", value: "91.4%", severity: "Critical", status: "Active", time: "10:42 AM" },
  { id: "ALT-1041", name: "Memory Usage Warning", value: "86.2%", severity: "Warning", status: "Active", time: "10:18 AM" },
  { id: "ALT-1040", name: "Disk Usage Warning", value: "82.5%", severity: "Warning", status: "Active", time: "09:56 AM" },
  { id: "ALT-1039", name: "CPU Usage Recovered", value: "48.2%", severity: "Info", status: "Recovered", time: "09:30 AM" }
];

const processes = [
  { name: "python.exe", cpu: "12.8%", memory: "486 MB", pid: "2840" },
  { name: "postgres.exe", cpu: "8.4%", memory: "362 MB", pid: "1924" },
  { name: "node.exe", cpu: "5.2%", memory: "248 MB", pid: "4612" },
  { name: "System", cpu: "2.1%", memory: "128 MB", pid: "4" }
];

function MetricCard({ title, value, detail, icon: Icon, type }) {
  return (
    <div className="demo-metric-card">
      <div className="demo-metric-top">
        <span>{title}</span>
        <Icon size={19} />
      </div>
      <div className="demo-metric-value">{value}</div>
      <div className="demo-metric-detail">{detail}</div>
      <div className="demo-progress">
        <div className={`demo-progress-fill ${type || ""}`} style={{ width: value }} />
      </div>
    </div>
  );
}

export default function DemoDashboard({ onBack, onAdminLogin }) {
  return (
    <main className="demo-page">
      <header className="demo-header">
        <div className="demo-brand">
          <div className="demo-brand-icon"><Activity size={21} /></div>
          <div>
            <strong>InfraWatch</strong>
            <span>Infrastructure Monitoring</span>
          </div>
        </div>
        <div className="demo-header-actions">
          <span className="demo-data-badge">DEMO DATA</span>
          <button className="demo-admin-button" onClick={onAdminLogin}>
            <LockKeyhole size={15} /> Admin Login
          </button>
          <button className="demo-back-button" onClick={onBack}>
            <ArrowLeft size={15} /> Home
          </button>
        </div>
      </header>

      <section className="demo-content">
        <div className="demo-heading">
          <div>
            <div className="demo-eyebrow">PUBLIC PREVIEW / READ ONLY</div>
            <h1>Monitoring Dashboard</h1>
            <p>Explore infrastructure health and system performance.</p>
          </div>
          <div className="demo-status">
            <span className="demo-status-dot" /> All Systems Operational
          </div>
        </div>

        <div className="demo-notice">
          <ShieldCheck size={18} />
          <span>This dashboard uses fixed sample data. No live devices or private records are connected.</span>
        </div>

        <div className="demo-section-heading">
          <h2>System Overview</h2>
          <span>Sample Host: demo-node-01</span>
        </div>

        <div className="demo-metrics-grid">
          <MetricCard title="CPU Usage" value="42.6%" detail="Within normal range" icon={Cpu} />
          <MetricCard title="Memory Usage" value="67.2%" detail="8.6 GB / 12.8 GB" icon={MemoryStick} />
          <MetricCard title="Disk Usage" value="58.4%" detail="292 GB / 500 GB" icon={HardDrive} />
          <MetricCard title="Network Usage" value="24.8%" detail="124 Mbps throughput" icon={Network} />
        </div>

        <div className="demo-main-grid">
          <section className="demo-panel demo-chart-panel">
            <div className="demo-panel-heading">
              <div>
                <h2>Performance History</h2>
                <p>CPU, memory and disk utilization</p>
              </div>
              <span className="demo-period">Last 8 hours</span>
            </div>
            <div className="demo-chart">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={history}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#ece8df" />
                  <XAxis dataKey="time" tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11 }} axisLine={false} tickLine={false} />
                  <Tooltip />
                  <Legend />
                  <Area type="monotone" dataKey="cpu" name="CPU" stroke="#71865e" fill="#71865e" fillOpacity={0.12} />
                  <Area type="monotone" dataKey="memory" name="Memory" stroke="#d59b52" fill="#d59b52" fillOpacity={0.10} />
                  <Area type="monotone" dataKey="disk" name="Disk" stroke="#7896a5" fill="#7896a5" fillOpacity={0.08} />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          </section>

          <section className="demo-panel demo-health-panel">
            <div className="demo-panel-heading">
              <div>
                <h2>System Health</h2>
                <p>Host status overview</p>
              </div>
              <CheckCircle size={20} color="#71865e" />
            </div>
            <div className="demo-health-main">
              <div className="demo-health-icon"><Server size={25} /></div>
              <div><strong>demo-node-01</strong><span>Windows Host</span></div>
            </div>
            <div className="demo-health-row"><span>System Status</span><strong className="demo-good">Healthy</strong></div>
            <div className="demo-health-row"><span>Uptime</span><strong>12d 08h 34m</strong></div>
            <div className="demo-health-row"><span>Agent Status</span><strong className="demo-good">Connected</strong></div>
            <div className="demo-health-row"><span>Last Updated</span><strong>4:00 PM</strong></div>
          </section>
        </div>

        <div className="demo-section-heading">
          <h2>Alert Overview</h2>
          <span>Sample alert records</span>
        </div>

        <div className="demo-alert-summary">
          <div><span>Total Alerts</span><strong>12</strong></div>
          <div><span>Active</span><strong className="demo-danger">3</strong></div>
          <div><span>Recovered</span><strong className="demo-good">9</strong></div>
          <div><span>Critical</span><strong className="demo-danger">1</strong></div>
        </div>

        <section className="demo-panel demo-table-panel">
          <div className="demo-panel-heading">
            <div><h2>Recent Alerts</h2><p>Example monitoring events</p></div>
            <AlertTriangle size={20} color="#b77936" />
          </div>
          <div className="demo-table-wrap">
            <table className="demo-table">
              <thead><tr><th>Alert</th><th>Metric Value</th><th>Severity</th><th>Status</th><th>Time</th></tr></thead>
              <tbody>
                {alerts.map((alert) => (
                  <tr key={alert.id}>
                    <td><strong>{alert.name}</strong><small>{alert.id}</small></td>
                    <td>{alert.value}</td>
                    <td><span className={`demo-tag ${alert.severity.toLowerCase()}`}>{alert.severity}</span></td>
                    <td>{alert.status}</td>
                    <td>{alert.time}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <section className="demo-panel demo-table-panel">
          <div className="demo-panel-heading">
            <div><h2>Top Processes</h2><p>Example resource consumption</p></div>
            <Cpu size={20} color="#71865e" />
          </div>
          <div className="demo-table-wrap">
            <table className="demo-table">
              <thead><tr><th>Process</th><th>PID</th><th>CPU Usage</th><th>Memory</th></tr></thead>
              <tbody>
                {processes.map((process) => (
                  <tr key={process.pid}>
                    <td><strong>{process.name}</strong></td>
                    <td>{process.pid}</td>
                    <td>{process.cpu}</td>
                    <td>{process.memory}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        <footer className="demo-footer">
          <span>InfraWatch · Infrastructure Monitoring Platform</span>
          <span>Public Demo · Static Sample Data</span>
        </footer>
      </section>
    </main>
  );
}
