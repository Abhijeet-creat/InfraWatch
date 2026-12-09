
import { useEffect, useState } from "react";
import api, { API } from "./api";
import { Cpu, MemoryStick, HardDrive, TrendingUp, Activity } from "lucide-react";


const metricConfig = [
  {
    key: "cpu",
    title: "CPU Performance",
    icon: Cpu,
    color: "#a36f4f",
  },
  {
    key: "memory",
    title: "Memory Performance",
    icon: MemoryStick,
    color: "#77866b",
  },
  {
    key: "disk",
    title: "Disk Performance",
    icon: HardDrive,
    color: "#b59a65",
  },
];

function PerformanceAnalytics({ source, timeRange }) {
  const [analytics, setAnalytics] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;

    const fetchAnalytics = async () => {
      setLoading(true);
      setError("");

      try {
        const response = await api.get(
          `${API}/performance-analytics?source=${source}&time_range=${timeRange}`,
          { timeout: 10000 }
        );

        if (!cancelled) {
          setAnalytics(response.data);
        }
      } catch (err) {
        console.error("Analytics loading error:", err);

        if (!cancelled) {
          setError("Unable to load performance analytics.");
          setAnalytics(null);
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    fetchAnalytics();

    return () => {
      cancelled = true;
    };
  }, [source, timeRange]);

  return (
    <section className="analytics-section">
      <div className="analytics-heading">
        <div>
          <h2>Advanced Performance Analytics</h2>
          <p>
            Statistical overview of resource utilization
          </p>
        </div>

        <div className="analytics-period">
          <Activity size={15} />
          {timeRange === "all" ? "All Time" : `Last ${timeRange}`}
        </div>
      </div>

      {loading ? (
        <div className="analytics-message">
          Loading performance analytics...
        </div>
      ) : error ? (
        <div className="analytics-message analytics-error">
          {error}
        </div>
      ) : !analytics || analytics.sample_count === 0 ? (
        <div className="analytics-message">
          No metrics available for this time range.
        </div>
      ) : (
        <>
          <div className="analytics-sample-count">
            <TrendingUp size={16} />
            Calculated from{" "}
            <strong>{analytics.sample_count.toLocaleString()}</strong>
            {" "}monitoring records
          </div>

          <div className="analytics-grid">
            {metricConfig.map((metric) => {
              const Icon = metric.icon;
              const values = analytics[metric.key];

              return (
                <div className="analytics-card" key={metric.key}>
                  <div className="analytics-card-heading">
                    <div>
                      <p>{metric.title}</p>
                      <h3>
                        {values.average?.toFixed(2) ?? "â€”"}%
                      </h3>
                      <span>Average utilization</span>
                    </div>

                    <div
                      className="analytics-icon"
                      style={{ color: metric.color }}
                    >
                      <Icon size={23} />
                    </div>
                  </div>

                  <div className="analytics-values">
                    <div>
                      <span>Peak</span>
                      <strong>
                        {values.maximum?.toFixed(2) ?? "â€”"}%
                      </strong>
                    </div>

                    <div>
                      <span>Minimum</span>
                      <strong>
                        {values.minimum?.toFixed(2) ?? "â€”"}%
                      </strong>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      <style>{`
        .analytics-section {
          margin: 30px 0;
        }

        .analytics-heading {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 15px;
          flex-wrap: wrap;
          margin-bottom: 16px;
        }

        .analytics-heading h2 {
          margin: 0;
          font-family: Georgia, serif;
          font-size: 21px;
          color: #42342a;
        }

        .analytics-heading p {
          margin: 5px 0 0;
          color: #938477;
          font-size: 12px;
        }

        .analytics-period {
          display: flex;
          align-items: center;
          gap: 7px;
          padding: 9px 12px;
          background: #fffdf8;
          border: 1px solid #e9e0d3;
          border-radius: 9px;
          color: #796b5c;
          font-size: 12px;
        }

        .analytics-sample-count {
          display: flex;
          align-items: center;
          gap: 8px;
          margin-bottom: 14px;
          color: #897c70;
          font-size: 12px;
        }

        .analytics-sample-count strong {
          color: #493b31;
        }

        .analytics-grid {
          display: grid;
          grid-template-columns: repeat(3, minmax(0, 1fr));
          gap: 16px;
        }

        .analytics-card {
          padding: 21px;
          background: #fffdf8;
          border: 1px solid #e9e0d3;
          border-radius: 14px;
          box-shadow: 0 3px 12px rgba(75,55,35,.035);
        }

        .analytics-card-heading {
          display: flex;
          justify-content: space-between;
          align-items: flex-start;
          gap: 10px;
        }

        .analytics-card-heading p {
          margin: 0;
          color: #948578;
          font-size: 12px;
        }

        .analytics-card-heading h3 {
          margin: 9px 0 3px;
          color: #3c3028;
          font-size: 29px;
        }

        .analytics-card-heading span {
          color: #9a8d80;
          font-size: 11px;
        }

        .analytics-icon {
          width: 43px;
          height: 43px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: #f5efe5;
          border-radius: 11px;
        }

        .analytics-values {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 12px;
          margin-top: 22px;
          padding-top: 15px;
          border-top: 1px solid #eee7dd;
        }

        .analytics-values div {
          display: flex;
          flex-direction: column;
          gap: 6px;
        }

        .analytics-values span {
          color: #948578;
          font-size: 11px;
        }

        .analytics-values strong {
          color: #493b31;
          font-size: 17px;
        }

        .analytics-message {
          padding: 25px;
          text-align: center;
          background: #fffdf8;
          border: 1px solid #e9e0d3;
          border-radius: 12px;
          color: #897c70;
          font-size: 13px;
        }

        .analytics-error {
          color: #a34c35;
        }

        @media(max-width: 800px) {
          .analytics-grid {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </section>
  );
}

export default PerformanceAnalytics;

