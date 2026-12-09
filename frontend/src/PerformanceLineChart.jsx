import { ResponsiveContainer, LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip } from "recharts";
import { WifiOff } from "lucide-react";

function formatDate(date) {
  if (!date) return "as?";

  const parsed = new Date(date);

  if (Number.isNaN(parsed.getTime())) return "as?";

  return parsed.toLocaleString();
}

function ChartTooltip({ active, payload }) {
  if (!active || !payload?.length) return null;

  const point = payload[0]?.payload;

  if (point?.isGap) {
    return (
      <div className="chart-tooltip">
        <strong>
          <WifiOff size={14} /> Monitoring interruption
        </strong>

        <p>No metrics were received during this period.</p>
        <span>{point.gapDuration}</span>
      </div>
    );
  }

  return (
    <div className="chart-tooltip">
      <strong>{formatDate(point?.recorded_at)}</strong>

      {payload.map((entry) => (
        <div className="tooltip-row" key={entry.dataKey}>
          <span style={{ color: entry.color }}>??</span>
          {entry.name}
          <b>{Number(entry.value).toFixed(1)}%</b>
        </div>
      ))}
    </div>
  );
}

export default function PerformanceLineChart({
  chartData,
  visibleLines,
  chartTickFormatter,
}) {
  return (
    <div className="chart-container">
      <ResponsiveContainer width="100%" height="100%">
        <LineChart
          data={chartData}
          margin={{ top: 15, right: 20, left: -12, bottom: 8 }}
        >
          <CartesianGrid
            strokeDasharray="3 3"
            stroke="#e9e0d5"
            vertical={false}
          />

          <XAxis
            dataKey="timestamp"
            type="number"
            scale="time"
            domain={["dataMin", "dataMax"]}
            tickFormatter={chartTickFormatter}
            tick={{ fill: "#938578", fontSize: 10 }}
            axisLine={{ stroke: "#e3d9cc" }}
            tickLine={false}
            minTickGap={45}
          />

          <YAxis
            domain={[0, 100]}
            tick={{ fill: "#938578", fontSize: 11 }}
            axisLine={false}
            tickLine={false}
            tickFormatter={(value) => `${value}%`}
          />

          <Tooltip
            content={<ChartTooltip />}
            filterNull={false}
            isAnimationActive={false}
          />

          {visibleLines.cpu_usage && (
            <Line
              type="monotone"
              dataKey="cpu_usage"
              name="CPU"
              stroke="#a36f4f"
              strokeWidth={2.5}
              dot={false}
              activeDot={{ r: 5 }}
              connectNulls={false}
              isAnimationActive={false}
            />
          )}

          {visibleLines.memory_usage && (
            <Line
              type="monotone"
              dataKey="memory_usage"
              name="Memory"
              stroke="#77866b"
              strokeWidth={2.5}
              dot={false}
              activeDot={{ r: 5 }}
              connectNulls={false}
              isAnimationActive={false}
            />
          )}

          {visibleLines.disk_usage && (
            <Line
              type="monotone"
              dataKey="disk_usage"
              name="Disk"
              stroke="#b59a65"
              strokeWidth={2.5}
              dot={false}
              activeDot={{ r: 5 }}
              connectNulls={false}
              isAnimationActive={false}
            />
          )}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}
