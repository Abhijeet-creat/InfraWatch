import { useCallback, useEffect, useState } from "react";
import api, { API } from "./api";
import {
  Activity,
  ArrowDownToLine,
  ArrowUpFromLine,
  RefreshCw,
  Wifi,
  Database
} from "lucide-react";

import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip
} from "recharts";


function formatBytes(bytes) {
  if (bytes === null || bytes === undefined) return "0 B";

  const units = ["B", "KB", "MB", "GB", "TB"];
  let value = Number(bytes);
  let index = 0;

  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index++;
  }

  return `${value.toFixed(2)} ${units[index]}`;
}

function formatRate(bytesPerSecond) {
  return `${formatBytes(bytesPerSecond)}/s`;
}

function NetworkCard({ title, value, subtitle, icon: Icon }) {
  return (
    <div className="network-card">
      <div className="network-card-top">
        <span>{title}</span>
        <div className="network-card-icon">
          <Icon size={19} />
        </div>
      </div>

      <h2>{value}</h2>
      <p>{subtitle}</p>
    </div>
  );
}

export default function NetworkMonitoring({
  source = "host",
  enabled = true,
  refreshInterval = 10000
}) {
  const [metrics, setMetrics] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [lastUpdated, setLastUpdated] = useState(null);

  const fetchNetworkMetrics = useCallback(async () => {
    try {
      const response = await api.get(
        `${API}/network-metrics?page=1&limit=100`
      );

      const records = response.data.metrics || [];

      setMetrics([...records].reverse());
      setError("");
      setLastUpdated(new Date());
    } catch (err) {
      console.error("Network metrics error:", err);
      setError("Unable to load network metrics.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    // Defer the initial fetch so the synchronous portion of the effect
    // does not trigger state updates directly (satisfies
    // react-hooks/set-state-in-effect while preserving first-load behavior).
    queueMicrotask(() => {
      fetchNetworkMetrics();
    });

    if (!enabled) return;

    const interval = setInterval(
      fetchNetworkMetrics,
      refreshInterval
    );

    return () => clearInterval(interval);
  }, [enabled, refreshInterval, fetchNetworkMetrics]);

  const latest = metrics[metrics.length - 1];
  const previous = metrics.length > 1
    ? metrics[metrics.length - 2]
    : null;

  const uploadRate = latest && previous
    ? Math.max(
        0,
        (latest.bytes_sent - previous.bytes_sent) / 20
      )
    : 0;

  const downloadRate = latest && previous
    ? Math.max(
        0,
        (latest.bytes_received - previous.bytes_received) / 20
      )
    : 0;

  const chartData = metrics.map((record) => ({
    time: new Date(record.recorded_at).toLocaleTimeString(
      [],
      { hour: "2-digit", minute: "2-digit", second: "2-digit" }
    ),
    uploaded: Number(record.bytes_sent),
    downloaded: Number(record.bytes_received)
  }));

  const totalRecords = metrics.length;

  return (
    <section className="network-monitoring">
      <style>{`
        .network-monitoring {
          margin-top: 28px;
          color: #292720;
        }

        .network-heading {
          display: flex;
          align-items: center;
          justify-content: space-between;
          flex-wrap: wrap;
          gap: 12px;
          margin-bottom: 20px;
        }

        .network-heading h2 {
          font-size: 21px;
          font-weight: 650;
          margin: 0;
        }

        .network-heading p {
          color: #858174;
          font-size: 13px;
          margin: 5px 0 0;
        }

        .network-refresh {
          display: flex;
          align-items: center;
          gap: 7px;
          border: 1px solid #ded9cc;
          background: #faf8f2;
          color: #514d42;
          border-radius: 9px;
          padding: 9px 13px;
          cursor: pointer;
          font-size: 13px;
        }

        .network-refresh:hover {
          background: #eee9dd;
        }

        .network-summary-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 14px;
          margin-bottom: 20px;
        }

        .network-card {
          background: #faf8f2;
          border: 1px solid #e7e1d5;
          border-radius: 13px;
          padding: 18px;
          min-width: 0;
        }

        .network-card-top {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 8px;
          color: #817b6e;
          font-size: 13px;
        }

        .network-card-icon {
          width: 34px;
          height: 34px;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 9px;
          background: #eee9dd;
          color: #8c7453;
          flex-shrink: 0;
        }

        .network-card h2 {
          font-size: 23px;
          margin: 17px 0 5px;
          font-weight: 650;
          overflow-wrap: anywhere;
        }

        .network-card p {
          margin: 0;
          font-size: 12px;
          color: #928c80;
        }

        .network-chart-panel {
          background: #faf8f2;
          border: 1px solid #e7e1d5;
          border-radius: 13px;
          padding: 20px;
        }

        .network-chart-header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          flex-wrap: wrap;
          gap: 10px;
          margin-bottom: 18px;
        }

        .network-chart-header h3 {
          margin: 0;
          font-size: 16px;
          font-weight: 650;
        }

        .network-chart-header span {
          font-size: 12px;
          color: #8b8579;
        }

        .network-chart {
          width: 100%;
          height: 280px;
        }

        .network-status {
          font-size: 13px;
          color: #777164;
          margin-top: 12px;
        }

        .network-error {
          color: #b45c45;
          padding: 15px;
          background: #f8eae4;
          border-radius: 9px;
          margin-bottom: 15px;
        }

        @media (max-width: 900px) {
          .network-summary-grid {
            grid-template-columns: repeat(2, minmax(0, 1fr));
          }
        }

        @media (max-width: 520px) {
          .network-summary-grid {
            grid-template-columns: 1fr;
          }

          .network-card h2 {
            font-size: 21px;
          }
        }
      `}</style>

      <div className="network-heading">
        <div>
          <h2>
            {source === "container"
              ? "Network Monitoring — Windows Host"
              : "Network Monitoring"}
          </h2>
          <p>
            {source === "container"
              ? "Windows host network traffic (not container-specific)"
              : "Windows host network traffic and activity"}
          </p>
        </div>

        <button
          className="network-refresh"
          onClick={() => {
            setLoading(true);
            fetchNetworkMetrics();
          }}
        >
          <RefreshCw size={15} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="network-error">{error}</div>
      )}

      {loading && metrics.length === 0 ? (
        <p className="network-status">
          Loading network metrics...
        </p>
      ) : (
        <>
          <div className="network-summary-grid">
            <NetworkCard
              title="Total Uploaded"
              value={formatBytes(latest?.bytes_sent)}
              subtitle="Cumulative data sent"
              icon={ArrowUpFromLine}
            />

            <NetworkCard
              title="Total Downloaded"
              value={formatBytes(latest?.bytes_received)}
              subtitle="Cumulative data received"
              icon={ArrowDownToLine}
            />

            <NetworkCard
              title="Upload Rate"
              value={formatRate(uploadRate)}
              subtitle="Estimated from recent samples"
              icon={Activity}
            />

            <NetworkCard
              title="Download Rate"
              value={formatRate(downloadRate)}
              subtitle="Estimated from recent samples"
              icon={Wifi}
            />
          </div>

          <div className="network-summary-grid">
            <NetworkCard
              title="Packets Sent"
              value={(latest?.packets_sent ?? 0).toLocaleString()}
              subtitle="Total outgoing packets"
              icon={ArrowUpFromLine}
            />

            <NetworkCard
              title="Packets Received"
              value={(latest?.packets_received ?? 0).toLocaleString()}
              subtitle="Total incoming packets"
              icon={ArrowDownToLine}
            />

            <NetworkCard
              title="Data Samples"
              value={totalRecords.toLocaleString()}
              subtitle="Loaded historical records"
              icon={Database}
            />

            <NetworkCard
              title="Agent"
              value={latest?.hostname || "Waiting"}
              subtitle="Reporting Windows host"
              icon={Activity}
            />
          </div>

          <div className="network-chart-panel">
            <div className="network-chart-header">
              <h3>Network Traffic History</h3>
              <span>
                {lastUpdated
                  ? `Updated ${lastUpdated.toLocaleTimeString()}`
                  : "Waiting for data"}
              </span>
            </div>

            {chartData.length > 0 ? (
              <div className="network-chart">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={chartData}
                    margin={{
                      top: 10,
                      right: 12,
                      left: 5,
                      bottom: 5
                    }}
                  >
                    <defs>
                      <linearGradient
                        id="uploadGradient"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="5%"
                          stopColor="#b77b50"
                          stopOpacity={0.25}
                        />
                        <stop
                          offset="95%"
                          stopColor="#b77b50"
                          stopOpacity={0}
                        />
                      </linearGradient>

                      <linearGradient
                        id="downloadGradient"
                        x1="0"
                        y1="0"
                        x2="0"
                        y2="1"
                      >
                        <stop
                          offset="5%"
                          stopColor="#71866e"
                          stopOpacity={0.25}
                        />
                        <stop
                          offset="95%"
                          stopColor="#71866e"
                          stopOpacity={0}
                        />
                      </linearGradient>
                    </defs>

                    <CartesianGrid
                      strokeDasharray="3 3"
                      stroke="#e8e2d7"
                    />

                    <XAxis
                      dataKey="time"
                      tick={{ fill: "#898274", fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      minTickGap={25}
                    />

                    <YAxis
                      tickFormatter={formatBytes}
                      tick={{ fill: "#898274", fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      width={75}
                    />

                    <Tooltip
                      formatter={(value) => formatBytes(value)}
                      contentStyle={{
                        background: "#fffdf8",
                        border: "1px solid #e7e1d5",
                        borderRadius: "9px",
                        fontSize: "12px"
                      }}
                    />

                    <Area
                      type="monotone"
                      dataKey="uploaded"
                      name="Uploaded"
                      stroke="#b77b50"
                      fill="url(#uploadGradient)"
                      strokeWidth={2}
                    />

                    <Area
                      type="monotone"
                      dataKey="downloaded"
                      name="Downloaded"
                      stroke="#71866e"
                      fill="url(#downloadGradient)"
                      strokeWidth={2}
                    />
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="network-status">
                No network history available yet.
              </p>
            )}
          </div>

          <p className="network-status">
            {enabled
              ? "Live data refresh is enabled."
              : "Automatic refresh is paused."}
            {" "}Showing the latest {totalRecords} records.
          </p>
        </>
      )}
    </section>
  );
}
