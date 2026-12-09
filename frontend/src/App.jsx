import {
  Fragment,
  Suspense,
  lazy,
  useEffect,
  useMemo,
  useRef,
  useState,
  useCallback,
} from "react";

const NetworkMonitoring = lazy(() => import("./NetworkMonitoring"));
const ProcessMonitoring = lazy(() => import("./ProcessMonitoring"));
const PerformanceAnalytics = lazy(() => import("./PerformanceAnalytics"));
const AlertSettings = lazy(() => import("./AlertSettings"));
const PerformanceLineChart = lazy(() => import("./PerformanceLineChart"));
const DemoDashboard = lazy(() => import("./DemoDashboard"));

import LandingScreen from "./LandingScreen";

import axios from "axios";
import api, { API } from "./api";

import {
  Activity,
  AlertCircle,
  AlertTriangle,
  CheckCircle,
  Clock,
  Mail,
  Cpu,
  Database,
  HardDrive,
  MemoryStick,
  RefreshCw,
  Server,
  ShieldCheck,
  TrendingUp,
  Search,
  ChevronDown,
  ChevronUp,
  WifiOff,
} from "lucide-react";

const PAGE_LIMIT = 30;
const AGENT_TIMEOUT = 40;

function getHealthStatus(system, settings) {
  if (!system) return "Loading";

  const metrics = [
    [system.cpu_usage, settings.cpu_warning, settings.cpu_critical],
    [system.memory_usage, settings.memory_warning, settings.memory_critical],
    [system.disk_usage, settings.disk_warning, settings.disk_critical],
  ];

  if (metrics.some(([value, , critical]) => Number(value) >= critical)) {
    return "Critical";
  }

  if (metrics.some(([value, warning]) => Number(value) >= warning)) {
    return "Warning";
  }

  return "Healthy";
}

function formatDate(date) {
  if (!date) return "—";

  const parsed = new Date(date);

  if (Number.isNaN(parsed.getTime())) return "—";

  return parsed.toLocaleString();
}

function MetricCard({ title, value, icon: Icon, color, description }) {
  const number = Number(value) || 0;

  return (
    <div className="metric-card">
      <div className="metric-top">
        <div>
          <p className="muted">{title}</p>
          <h2>
            {number.toFixed(1)}
            <span className="percent">%</span>
          </h2>
        </div>

        <div className="metric-icon" style={{ color }}>
          <Icon size={22} />
        </div>
      </div>

      <div className="metric-bottom">
        <div className="progress-track">
          <div
            className="progress-fill"
            style={{
              width: `${Math.min(number, 100)}%`,
              background: color,
            }}
          />
        </div>

        <span>{description}</span>
      </div>
    </div>
  );
}

function SummaryCard({ title, value, icon: Icon, color }) {
  return (
    <div className="summary-card">
      <div className="summary-icon" style={{ color }}>
        <Icon size={21} />
      </div>

      <div>
        <p className="muted">{title}</p>
        <h2>{value ?? 0}</h2>
      </div>
    </div>
  );
}

function StatusBadge({ status }) {
  const normalized = String(status || "").toLowerCase();

  let className = "badge-neutral";

  if (
    normalized === "critical" ||
    normalized === "failed" ||
    normalized === "offline" ||
    normalized === "disconnected"
  ) {
    className = "badge-critical";
  } else if (
    normalized === "recovered" ||
    normalized === "healthy" ||
    normalized === "sent" ||
    normalized === "online" ||
    normalized === "connected"
  ) {
    className = "badge-recovered";
  } else if (normalized === "warning") {
    className = "badge-warning";
  } else if (normalized === "active") {
    className = "badge-active";
  }

  return (
    <span className={`status-badge ${className}`}>
      {status || "Unknown"}
    </span>
  );
}

function Pagination({ page, totalPages, onPrevious, onNext, loading }) {
  return (
    <div className="pagination">
      <button
        className="page-button"
        onClick={onPrevious}
        disabled={page <= 1 || loading}
      >
        Previous
      </button>

      <span>
        Page {page} of {Math.max(totalPages, 1)}
      </span>

      <button
        className="page-button"
        onClick={onNext}
        disabled={page >= totalPages || loading}
      >
        Next
      </button>
    </div>
  );
}

function isActive(alert) {
  return String(alert.status || "").toLowerCase() === "active";
}

function isRecovered(alert) {
  return String(alert.status || "").toLowerCase() === "recovered";
}

function isCritical(alert) {
  return String(alert.severity || "").toLowerCase() === "critical";
}

function isAcknowledged(alert) {
  return (
    alert.acknowledged === true ||
    alert.acknowledged === 1 ||
    alert.acknowledged === "true"
  );
}

// Priority:
// 1. Active, unacknowledged critical
// 2. Active, unacknowledged warning
// 3. Active, acknowledged critical
// 4. Active, acknowledged warning
// 5. Recovered critical
// 6. Recovered warning
function getAlertPriority(alert) {
  if (isActive(alert) && isCritical(alert) && !isAcknowledged(alert)) {
    return 1;
  }

  if (isActive(alert) && !isAcknowledged(alert)) {
    return 2;
  }

  if (isActive(alert) && isCritical(alert)) {
    return 3;
  }

  if (isActive(alert)) {
    return 4;
  }

  if (isRecovered(alert) && isCritical(alert)) {
    return 5;
  }

  if (isRecovered(alert)) {
    return 6;
  }

  return 7;
}

function Dashboard({ onLogout }) {
  const [system, setSystem] = useState(null);
  const [history, setHistory] = useState([]);
  const [chartHistory, setChartHistory] = useState([]);

  // This now contains ALL alert records fetched from the backend.
  const [alerts, setAlerts] = useState([]);

  const [alertSettings, setAlertSettings] = useState({
    cpu_warning: 73.7,
    cpu_critical: 85,
    memory_warning: 80,
    memory_critical: 90,
    disk_warning: 75,
    disk_critical: 90,
  });

  const [alertSummary, setAlertSummary] = useState({
    total_alerts: 0,
    active_alerts: 0,
    recovered_alerts: 0,
    acknowledged_alerts: 0,
    unacknowledged_alerts: 0,
    acknowledged_active_alerts: 0,
    unacknowledged_active_alerts: 0,
    unacknowledged_critical_alerts: 0,
  });

  const [emailHistory, setEmailHistory] = useState([]);
  const [totalMetrics, setTotalMetrics] = useState(0);

  const [selectedSource, setSelectedSource] = useState("container");
  const [timeRange, setTimeRange] = useState("all");

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastUpdated, setLastUpdated] = useState(null);
  const [error, setError] = useState("");
  const [apiStatus, setApiStatus] = useState("Checking");

  const [lastMetricAt, setLastMetricAt] = useState(null);
  // Initialize to 0 to avoid calling Date.now() during render (impure
  // state initialization). The real timestamp is set inside the tick
  // effect below, so the value is populated as soon as the component
  // commits as” before any metric arrives, `agentAge` is null anyway.
  const [statusClock, setStatusClock] = useState(0);

  const [retryMessage, setRetryMessage] = useState("");

  // Bumping this state requests the retry driver effect (below) to
  // schedule a delayed re-collection. Using a state + effect here
  // (instead of calling collectMetrics from inside its own body) avoids
  // a self-reference to the useCallback binding that violates
  // react-hooks/immutability's temporal-dead-zone check.
  const [retryRequestId, setRetryRequestId] = useState(0);

  const [metricsPage, setMetricsPage] = useState(1);
  const [metricsTotalPages, setMetricsTotalPages] = useState(1);
  const [metricsPageLoading, setMetricsPageLoading] = useState(false);

  // Alert pagination is now client-side.
  const [alertsPage, setAlertsPage] = useState(1);

  const [alertStatusFilter, setAlertStatusFilter] = useState("All");
  const [alertSeverityFilter, setAlertSeverityFilter] = useState("All");
  const [alertAcknowledgementFilter, setAlertAcknowledgementFilter] =
    useState("All");

  const [alertSearch, setAlertSearch] = useState("");
  const [expandedAlert, setExpandedAlert] = useState(null);

  const [acknowledgingAlertId, setAcknowledgingAlertId] = useState(null);
  const [alertActionMessage, setAlertActionMessage] = useState("");

  const [metricsSearch, setMetricsSearch] = useState("");
  const [metricsFilter, setMetricsFilter] = useState("All");

  const [visibleLines, setVisibleLines] = useState({
    cpu_usage: true,
    memory_usage: true,
    disk_usage: true,
  });

  const [monitoringEnabled, setMonitoringEnabled] = useState(true);
  const [intervalSeconds, setIntervalSeconds] = useState(10);

  const isCollecting = useRef(false);
  const retryTimeoutRef = useRef(null);
  const retryAttemptRef = useRef(0);
  const processedRetryIdRef = useRef(0);
  const metricsPageRef = useRef(1);
  const alertsPageRef = useRef(1);

  const sourceName =
    selectedSource === "host" ? "Windows Host" : "Docker Container";

  useEffect(() => {
    // Populate the clock asynchronously to avoid calling Date.now() during
    // render, then keep it ticking every 5 seconds.
    queueMicrotask(() => setStatusClock(Date.now()));

    const timer = setInterval(() => {
      setStatusClock(Date.now());
    }, 5000);

    return () => clearInterval(timer);
  }, []);

  const apiStatusClass =
    apiStatus === "Connected"
      ? "connected"
      : apiStatus === "Disconnected"
        ? "disconnected"
        : "checking";

  const dashboardStatus = !monitoringEnabled
    ? "Paused"
    : apiStatus === "Connected"
      ? "Active"
      : apiStatus === "Disconnected"
        ? "Connection Error"
        : "Connecting";

  const agentAge = lastMetricAt
    ? Math.max(0, (statusClock - lastMetricAt.getTime()) / 1000)
    : null;

  const agentStatus = !lastMetricAt
    ? "Waiting for Data"
    : agentAge <= AGENT_TIMEOUT
      ? "Online"
      : "Offline";

  // METRICS PAGINATION
  const loadMetricsPage = async (page) => {
    if (page < 1 || page > metricsTotalPages || metricsPageLoading) return;

    setMetricsPageLoading(true);

    try {
      const response = await api.get(
        `${API}/source-metrics-history?source=${selectedSource}&page=${page}&limit=${PAGE_LIMIT}&time_range=${timeRange}`,
        { timeout: 15000 }
      );

      metricsPageRef.current = page;
      setMetricsPage(page);
      setHistory(response.data.records || []);
      setMetricsTotalPages(response.data.total_pages || 1);
      setTotalMetrics(response.data.total_records || 0);
    } catch (err) {
      console.error("Metrics pagination error:", err);
      setError("Unable to load the selected metrics page.");
      setApiStatus("Disconnected");
    } finally {
      setMetricsPageLoading(false);
    }
  };

  // FETCH ALL ALERT PAGES
  // The backend still returns paginated results.
  // This function requests every page and combines the records.
  const fetchAllAlerts = async (source) => {
    const firstResponse = await api.get(
      `${API}/alerts?source=${source}&page=1&limit=${PAGE_LIMIT}`,
      { timeout: 15000 }
    );

    const firstRecords = firstResponse.data.records || [];
    const totalPages = Math.max(
      Number(firstResponse.data.total_pages) || 1,
      1
    );

    if (totalPages === 1) {
      return firstRecords;
    }

    const pageRequests = [];

    for (let page = 2; page <= totalPages; page++) {
      pageRequests.push(
        api.get(
          `${API}/alerts?source=${source}&page=${page}&limit=${PAGE_LIMIT}`,
          { timeout: 15000 }
        )
      );
    }

    const responses = await Promise.all(pageRequests);

    const remainingRecords = responses.flatMap(
      (response) => response.data.records || []
    );

    return [...firstRecords, ...remainingRecords];
  };

  // ACKNOWLEDGE ALERT
  const handleAcknowledgeAlert = async (alertId) => {
    if (acknowledgingAlertId !== null) return;

    setAcknowledgingAlertId(alertId);
    setAlertActionMessage("");

    try {
      const response = await api.put(
        `${API}/alerts/${alertId}/acknowledge`,
        {},
        { timeout: 10000 }
      );

      const acknowledgedAlert = response.data.alert;

      setAlerts((previousAlerts) =>
        previousAlerts.map((alert) =>
          alert.id === alertId
            ? {
                ...alert,
                acknowledged: acknowledgedAlert.acknowledged,
                acknowledged_at: acknowledgedAlert.acknowledged_at,
                acknowledged_by: acknowledgedAlert.acknowledged_by,
              }
            : alert
        )
      );

      setAlertActionMessage(
        `Alert #${alertId} acknowledged successfully.`
      );

      try {
        const summaryResponse = await api.get(
          `${API}/alerts/summary?source=${selectedSource}`,
          { timeout: 10000 }
        );

        setAlertSummary(summaryResponse.data);
      } catch (summaryError) {
        console.error("Summary refresh error:", summaryError);
      }
    } catch (err) {
      console.error("Alert acknowledgement error:", err);

      setAlertActionMessage(
        err.response?.data?.detail ||
          "Unable to acknowledge this alert."
      );
    } finally {
      setAcknowledgingAlertId(null);
    }
  };

  // MAIN METRICS COLLECTION
  // Retries are requested by bumping retryRequestId; the dedicated
  // retry-driver effect below schedules the delayed re-collection.
  const collectMetrics = useCallback(async (manual = false) => {
    if (isCollecting.current) return;

    isCollecting.current = true;

    if (manual) setRefreshing(true);

    try {
      setError("");

      if (selectedSource === "container") {
        await api.post(
          `${API}/save-metrics`,
          {},
          { timeout: 10000 }
        );

        await api.post(
          `${API}/check-alerts`,
          {},
          { timeout: 10000 }
        );
      }

      const systemEndpoint =
        selectedSource === "host"
          ? "/host-system-info"
          : "/system-info";

      const [
        systemRes,
        historyRes,
        chartHistoryRes,
        latestMetricRes,
        allAlerts,
        alertSummaryRes,
        emailHistoryRes,
      ] = await Promise.all([
        api.get(`${API}${systemEndpoint}`, { timeout: 10000 }),

        api.get(
          `${API}/source-metrics-history?source=${selectedSource}&page=${metricsPageRef.current}&limit=${PAGE_LIMIT}&time_range=${timeRange}`,
          { timeout: 10000 }
        ),

        api.get(
          `${API}/source-metrics-history?source=${selectedSource}&page=1&limit=100&time_range=${timeRange}`,
          { timeout: 10000 }
        ),

        api.get(
          `${API}/source-metrics-history?source=${selectedSource}&page=1&limit=1&time_range=all`,
          { timeout: 10000 }
        ),

        fetchAllAlerts(selectedSource),

        api.get(
          `${API}/alerts/summary?source=${selectedSource}`,
          { timeout: 10000 }
        ),

        api.get(`${API}/email-history`, { timeout: 10000 }),
      ]);

      setApiStatus("Connected");
      retryAttemptRef.current = 0;
      setRetryMessage("");

      if (retryTimeoutRef.current) {
        clearTimeout(retryTimeoutRef.current);
        retryTimeoutRef.current = null;
      }

      setSystem(systemRes.data);
      setHistory(historyRes.data.records || []);
      setChartHistory(chartHistoryRes.data.records || []);

      const latestMetric = (latestMetricRes.data.records || []).reduce(
        (latest, record) => {
          if (
            !latest ||
            new Date(record.recorded_at) > new Date(latest.recorded_at)
          ) {
            return record;
          }

          return latest;
        },
        null
      );

      setLastMetricAt(
        latestMetric ? new Date(latestMetric.recorded_at) : null
      );

      // Store every alert, not just the first page.
      setAlerts(allAlerts);

      setAlertSummary(alertSummaryRes.data);
      setEmailHistory(emailHistoryRes.data || []);

      setTotalMetrics(historyRes.data.total_records || 0);
      setMetricsTotalPages(historyRes.data.total_pages || 1);

      setLastUpdated(new Date());
      setLoading(false);
    } catch (err) {
      console.error("Monitoring error:", err);

      setApiStatus("Disconnected");

      // Ask the retry driver effect to schedule a delayed re-collection.
      // No self-reference to collectMetrics here.
      if (monitoringEnabled && !retryTimeoutRef.current) {
        setRetryRequestId((id) => id + 1);
      }

      if (err.code === "ECONNABORTED") {
        setError(
          "Request timed out. The backend is taking too long to respond."
        );
      } else {
        setError(
          selectedSource === "host"
            ? "Unable to retrieve Windows host metrics. Check whether the Windows agent is running."
            : "Unable to connect to the backend. Please check whether the API is running."
        );
      }

      setLoading(false);
    } finally {
      isCollecting.current = false;
      setRefreshing(false);
    }
  }, [selectedSource, timeRange, monitoringEnabled]);

  // RETRY DRIVER
  // Responds to retryRequestId changes by scheduling a delayed call to
  // collectMetrics. Because this effect is not inside collectMetrics'
  // own initializer, it may safely reference collectMetrics as” avoiding
  // the temporal-dead-zone error from react-hooks/immutability.
  useEffect(() => {
    if (!retryRequestId) return;
    if (!monitoringEnabled) return;
    if (retryTimeoutRef.current) return;
    if (retryRequestId === processedRetryIdRef.current) return;

    processedRetryIdRef.current = retryRequestId;

    const delays = [5000, 10000, 20000];
    const attempt = retryAttemptRef.current;

    if (attempt >= delays.length) {
      queueMicrotask(() =>
        setRetryMessage(
          "Maximum retries reached. Waiting for next monitoring cycle."
        )
      );
      return;
    }

    const delay = delays[attempt];
    retryAttemptRef.current += 1;

    queueMicrotask(() =>
      setRetryMessage(
        `Retry ${attempt + 1}/3 in ${delay / 1000} seconds...`
      )
    );

    const timer = setTimeout(() => {
      retryTimeoutRef.current = null;

      if (monitoringEnabled && !isCollecting.current) {
        collectMetrics();
      }
    }, delay);

    retryTimeoutRef.current = timer;

    return () => {
      clearTimeout(timer);
      if (retryTimeoutRef.current === timer) {
        retryTimeoutRef.current = null;
      }
    };
  }, [retryRequestId, monitoringEnabled, collectMetrics]);

  // AUTOMATIC MONITORING
  // The initial collection is deferred via queueMicrotask so the
  // synchronous portion of the effect does not call setState directly
  // (satisfies react-hooks/set-state-in-effect while preserving first-
  // load behavior). Subsequent polls go through the interval callback.
  useEffect(() => {
    if (!monitoringEnabled) return;

    queueMicrotask(() => {
      collectMetrics();
    });

    const interval = setInterval(
      collectMetrics,
      intervalSeconds * 1000
    );

    return () => {
      clearInterval(interval);

      if (retryTimeoutRef.current) {
        clearTimeout(retryTimeoutRef.current);
        retryTimeoutRef.current = null;
      }
    };
  }, [
    monitoringEnabled,
    intervalSeconds,
    selectedSource,
    timeRange,
    collectMetrics,
  ]);

  // SOURCE CHANGE
  const handleSourceChange = (newSource) => {
    if (newSource === selectedSource) return;

    setSelectedSource(newSource);

    metricsPageRef.current = 1;
    alertsPageRef.current = 1;

    setMetricsPage(1);
    setMetricsTotalPages(1);

    setAlertsPage(1);
    setAlerts([]);

    setHistory([]);
    setChartHistory([]);
    setSystem(null);
    setLastMetricAt(null);
    setTotalMetrics(0);

    setAlertSummary({
      total_alerts: 0,
      active_alerts: 0,
      recovered_alerts: 0,
      acknowledged_alerts: 0,
      unacknowledged_alerts: 0,
      acknowledged_active_alerts: 0,
      unacknowledged_active_alerts: 0,
      unacknowledged_critical_alerts: 0,
    });

    setLoading(true);
    setError("");
    setExpandedAlert(null);
    setAlertActionMessage("");

    setAlertsPage(1);
    setAlertStatusFilter("All");
    setAlertSeverityFilter("All");
    setAlertAcknowledgementFilter("All");
    setAlertSearch("");

    retryAttemptRef.current = 0;
    setRetryMessage("");

    if (retryTimeoutRef.current) {
      clearTimeout(retryTimeoutRef.current);
      retryTimeoutRef.current = null;
    }
  };

  // TIME RANGE CHANGE
  const handleTimeRangeChange = (newRange) => {
    if (newRange === timeRange) return;

    setTimeRange(newRange);
    metricsPageRef.current = 1;

    setMetricsPage(1);
    setMetricsTotalPages(1);
    setHistory([]);
    setChartHistory([]);
    setTotalMetrics(0);
  };

  // CHART DATA
  const sortedChartRecords = useMemo(
    () =>
      [...chartHistory].sort(
        (a, b) =>
          new Date(a.recorded_at) - new Date(b.recorded_at)
      ),
    [chartHistory]
  );

  const gapThreshold = Math.max(intervalSeconds * 2.5, 30) * 1000;

  const chartData = [];

  sortedChartRecords.forEach((item, index) => {
    const timestamp = new Date(item.recorded_at).getTime();

    if (index > 0) {
      const previous = sortedChartRecords[index - 1];
      const previousTime = new Date(previous.recorded_at).getTime();
      const difference = timestamp - previousTime;

      if (difference > gapThreshold) {
        const midpoint = previousTime + difference / 2;
        const gapMinutes = Math.round(difference / 60000);

        let durationLabel;

        if (gapMinutes >= 60) {
          const hours = Math.floor(gapMinutes / 60);
          const minutes = gapMinutes % 60;

          durationLabel = `${hours}h ${minutes}m`;
        } else {
          durationLabel = `${gapMinutes} minutes`;
        }

        chartData.push({
          timestamp: midpoint,
          recorded_at: new Date(midpoint).toISOString(),
          cpu_usage: null,
          memory_usage: null,
          disk_usage: null,
          isGap: true,
          gapDuration: `No data for approximately ${durationLabel}`,
        });
      }
    }

    chartData.push({
      ...item,
      timestamp,
      isGap: false,
    });
  });

  const chartGaps = chartData.filter((item) => item.isGap);

  const chartTickFormatter = (timestamp) => {
    const date = new Date(timestamp);

    if (timeRange === "7d" || timeRange === "all") {
      return (
        date.toLocaleDateString([], {
          day: "2-digit",
          month: "short",
        }) +
        " " +
        date.toLocaleTimeString([], {
          hour: "2-digit",
          minute: "2-digit",
        })
      );
    }

    return date.toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    });
  };

  const toggleLine = (key) => {
    setVisibleLines((previous) => ({
      ...previous,
      [key]: !previous[key],
    }));
  };

  // GLOBAL ALERT FILTERING
  // Filtering now applies to the complete alerts array.
  const filteredAlerts = useMemo(() => {
    const searchText = alertSearch.trim().toLowerCase();

    return alerts
      .filter((alert) => {
        const status = String(alert.status || "").toLowerCase();
        const severity = String(alert.severity || "").toLowerCase();

        const matchesStatus =
          alertStatusFilter === "All" ||
          status === alertStatusFilter.toLowerCase();

        const matchesSeverity =
          alertSeverityFilter === "All" ||
          severity === alertSeverityFilter.toLowerCase();

        const matchesAcknowledgement =
          alertAcknowledgementFilter === "All" ||
          (
            alertAcknowledgementFilter === "Acknowledged" &&
            isAcknowledged(alert)
          ) ||
          (
            alertAcknowledgementFilter === "Unacknowledged" &&
            !isAcknowledged(alert)
          );

        const searchableText = [
          alert.id,
          alert.metric_name,
          alert.message,
          alert.hostname,
          alert.severity,
          alert.status,
          alert.metric_value,
          alert.acknowledged_by,
        ]
          .filter((value) => value !== null && value !== undefined)
          .join(" ")
          .toLowerCase();

        const matchesSearch =
          !searchText || searchableText.includes(searchText);

        return (
          matchesStatus &&
          matchesSeverity &&
          matchesAcknowledgement &&
          matchesSearch
        );
      })
      .sort((a, b) => {
        const priorityDifference =
          getAlertPriority(a) - getAlertPriority(b);

        if (priorityDifference !== 0) {
          return priorityDifference;
        }

        return (
          new Date(b.created_at || 0).getTime() -
          new Date(a.created_at || 0).getTime()
        );
      });
  }, [
    alerts,
    alertStatusFilter,
    alertSeverityFilter,
    alertAcknowledgementFilter,
    alertSearch,
  ]);

  // CLIENT-SIDE ALERT PAGINATION
  const alertsTotalPages = Math.max(
    1,
    Math.ceil(filteredAlerts.length / PAGE_LIMIT)
  );

  // Derive the effective page from user intent + current page count
  // instead of correcting state inside an effect. If filters shrink the
  // result set, the visible page clamps to the last valid page while the
  // stored `alertsPage` intent is preserved.
  const effectiveAlertsPage = Math.min(alertsPage, alertsTotalPages);

  const paginatedAlerts = useMemo(() => {
    const start = (effectiveAlertsPage - 1) * PAGE_LIMIT;

    return filteredAlerts.slice(start, start + PAGE_LIMIT);
  }, [filteredAlerts, effectiveAlertsPage]);

  const handleAlertFilterChange = (setter, value) => {
    setter(value);
    setAlertsPage(1);
    setExpandedAlert(null);
  };

  // METRICS FILTERING
  const filteredMetrics = history.filter((item) => {
    const searchText = metricsSearch.trim().toLowerCase();

    const matchesSearch =
      !searchText ||
      String(item.id).includes(searchText) ||
      item.hostname?.toLowerCase().includes(searchText);

    const matchesFilter =
      metricsFilter === "All" ||
      (
        metricsFilter === "High CPU" &&
        Number(item.cpu_usage) >= 80
      ) ||
      (
        metricsFilter === "High Memory" &&
        Number(item.memory_usage) >= 80
      ) ||
      (
        metricsFilter === "High Disk" &&
        Number(item.disk_usage) >= 80
      );

    return matchesSearch && matchesFilter;
  });

  const healthStatus = getHealthStatus(system, alertSettings);

  const systemInfo = [
    { label: "Hostname", value: system?.hostname || "N/A" },
    {
      label: "Operating System",
      value: system?.operating_system || "N/A",
    },
    {
      label: "Total Memory",
      value: system?.total_memory_gb
        ? `${system.total_memory_gb} GB`
        : "N/A",
    },
    {
      label: "Total Disk",
      value: system?.total_disk_gb
        ? `${system.total_disk_gb} GB`
        : "N/A",
    },
  ];

  // GLOBAL ALERT STATISTICS
  const activeAlerts = alerts.filter(isActive);

  const criticalActiveAlerts = activeAlerts.filter(isCritical).length;

  const warningActiveAlerts = activeAlerts.filter(
    (alert) => !isCritical(alert)
  ).length;

  const recoveredCriticalAlerts = alerts.filter(
    (alert) => isRecovered(alert) && isCritical(alert)
  ).length;

  const acknowledgedAlerts = alerts.filter(isAcknowledged).length;

  const unacknowledgedAlerts =
    alerts.length - acknowledgedAlerts;

  const acknowledgedActiveAlerts = activeAlerts.filter(
    isAcknowledged
  ).length;

  const unacknowledgedActiveAlerts = activeAlerts.filter(
    (alert) => !isAcknowledged(alert)
  ).length;

  const unacknowledgedCriticalAlerts = activeAlerts.filter(
    (alert) => isCritical(alert) && !isAcknowledged(alert)
  ).length;

  // FILTER COUNTS
  const activeCount = alerts.filter(isActive).length;
  const recoveredCount = alerts.filter(isRecovered).length;

  const acknowledgedCount = alerts.filter(isAcknowledged).length;

  const unacknowledgedCount =
    alerts.length - acknowledgedCount;

  return (
    <div className="dashboard">
      <style>{`
        * { box-sizing: border-box; }

        body {
          margin: 0;
          background: #f5f1e9;
          font-family: Inter, Arial, sans-serif;
          color: #332a24;
        }

        button, select, input { font: inherit; }

        .dashboard {
          min-height: 100vh;
          padding: 30px;
          background: #f5f1e9;
        }

        .container { max-width: 1500px; margin: auto; }

        .header {
          display: flex;
          justify-content: space-between;
          align-items: center;
          gap: 20px;
          margin-bottom: 28px;
          flex-wrap: wrap;
        }

        .brand { display: flex; align-items: center; gap: 13px; }

        .brand-icon {
          width: 48px;
          height: 48px;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 14px;
          background: #493b31;
          color: #f8f2e8;
        }

        .brand h1 {
          margin: 0;
          font-family: Georgia, serif;
          font-size: 29px;
          font-weight: 600;
          color: #382a22;
        }

        .brand p { margin: 5px 0 0; color: #897c70; font-size: 13px; }

        .header-actions, .monitoring-controls {
          display: flex;
          align-items: center;
          gap: 12px;
          flex-wrap: wrap;
        }

        .live-indicator {
          display: flex;
          align-items: center;
          gap: 8px;
          color: #637b57;
          font-size: 13px;
          font-weight: 600;
        }

        .live-dot {
          width: 8px;
          height: 8px;
          border-radius: 50%;
          background: #718c60;
        }

        .api-status {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 9px 11px;
          border: 1px solid #e9e0d3;
          border-radius: 9px;
          background: #fffdf8;
          color: #66584b;
          font-size: 12px;
          font-weight: 600;
        }

        .api-status-dot {
          width: 9px;
          height: 9px;
          border-radius: 50%;
        }

        .api-status-dot.connected { background: #718c60; }
        .api-status-dot.disconnected { background: #dc5555; }
        .api-status-dot.checking { background: #d6a443; }

        .retry-status {
          display: flex;
          align-items: center;
          gap: 6px;
          padding: 8px 10px;
          border-radius: 8px;
          background: #f5efe5;
          color: #a36f4f;
          font-size: 12px;
        }

        .monitoring-select, .history-filter, .table-filter, .search-input {
          padding: 10px 12px;
          border: 1px solid #e2d6c5;
          border-radius: 9px;
          background: #fffdf8;
          color: #493b31;
          font-size: 12px;
          outline: none;
        }

        .monitoring-button, .refresh-button {
          display: flex;
          align-items: center;
          gap: 8px;
          padding: 11px 16px;
          border: 0;
          border-radius: 9px;
          color: white;
          cursor: pointer;
          font-size: 12px;
          font-weight: 600;
        }

        .monitoring-button { background: #71865e; }
        .monitoring-button.paused { background: #a36f4f; }
        .refresh-button { background: #493b31; }
        .refresh-button:disabled { opacity: .6; cursor: not-allowed; }

        .monitoring-status-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 15px;
          margin-bottom: 20px;
        }

        .monitoring-status-card {
          display: flex;
          align-items: center;
          gap: 13px;
          padding: 17px;
          background: #fffdf8;
          border: 1px solid #e9e0d3;
          border-radius: 12px;
        }

        .monitoring-status-icon {
          width: 40px;
          height: 40px;
          display: flex;
          align-items: center;
          justify-content: center;
          background: #f5efe5;
          border-radius: 10px;
          flex-shrink: 0;
        }

        .monitoring-status-card p {
          margin: 0 0 5px;
          color: #948578;
          font-size: 12px;
        }

        .monitoring-status-card h4 {
          margin: 0;
          color: #493b31;
          font-size: 14px;
        }

        .section-heading {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          margin: 30px 0 16px;
          flex-wrap: wrap;
        }

        .section-heading h2 {
          margin: 0;
          font-family: Georgia, serif;
          font-size: 21px;
          font-weight: 600;
          color: #42342a;
        }

        .section-heading p {
          margin: 5px 0 0;
          color: #938477;
          font-size: 12px;
        }

        .metric-grid {
          display: grid;
          grid-template-columns: repeat(3, 1fr);
          gap: 18px;
        }

        .metric-card, .panel, .summary-card {
          background: #fffdf8;
          border: 1px solid #e9e0d3;
          border-radius: 15px;
          box-shadow: 0 3px 12px rgba(75,55,35,.035);
        }

        .metric-card { padding: 22px; }

        .metric-top {
          display: flex;
          align-items: flex-start;
          justify-content: space-between;
        }

        .muted { margin: 0; color: #948578; font-size: 13px; }

        .metric-card h2 {
          margin: 10px 0 0;
          font-size: 31px;
          font-weight: 650;
          color: #3c3028;
        }

        .percent { margin-left: 2px; font-size: 17px; color: #948578; }

        .metric-icon, .summary-icon {
          width: 43px;
          height: 43px;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 12px;
          background: #f5efe5;
        }

        .metric-bottom { margin-top: 22px; }

        .progress-track {
          height: 7px;
          width: 100%;
          overflow: hidden;
          background: #eee7dc;
          border-radius: 20px;
        }

        .progress-fill {
          height: 100%;
          border-radius: 20px;
          transition: width .4s ease;
        }

        .metric-bottom span {
          display: block;
          margin-top: 9px;
          color: #9a8d80;
          font-size: 11px;
        }

        .health-panel {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 20px;
          padding: 21px 24px;
          background: #eee7da;
          border: 1px solid #e2d6c5;
          border-radius: 15px;
          margin-top: 20px;
        }

        .health-left { display: flex; align-items: center; gap: 15px; }

        .health-icon {
          width: 44px;
          height: 44px;
          display: flex;
          align-items: center;
          justify-content: center;
          border-radius: 12px;
          background: #fffaf1;
          color: #81704f;
        }

        .health-left h3 { margin: 0; font-size: 15px; }
        .health-left p { margin: 5px 0 0; color: #887b6e; font-size: 12px; }

        .summary-grid {
          display: grid;
          grid-template-columns: repeat(4, 1fr);
          gap: 15px;
        }

        .summary-card {
          display: flex;
          align-items: center;
          gap: 15px;
          padding: 19px;
        }

        .summary-icon { background: #f4eee4; }

        .summary-card h2 {
          margin: 6px 0 0;
          font-size: 23px;
          color: #3d3027;
        }

        .panel { padding: 22px; margin-bottom: 20px; min-width: 0; }

        .panel-title {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 15px;
          margin-bottom: 18px;
          flex-wrap: wrap;
        }

        .panel-title h3 {
          margin: 0;
          font-family: Georgia, serif;
          font-size: 18px;
          color: #45362c;
        }

        .panel-title p { margin: 5px 0 0; font-size: 12px; color: #988a7d; }

        .chart-container { width: 100%; height: 390px; margin-top: 12px; }

        .chart-controls, .chart-stats {
          display: flex;
          align-items: center;
          gap: 8px;
          flex-wrap: wrap;
          margin: 14px 0;
        }

        .line-toggle {
          display: flex;
          align-items: center;
          gap: 7px;
          padding: 8px 11px;
          border: 1px solid #e8dfd3;
          border-radius: 8px;
          background: #fffdf8;
          color: #69594c;
          font-size: 11px;
          cursor: pointer;
        }

        .line-toggle.selected { background: #f3eee5; border-color: #cfc0ac; font-weight: 700; }
        .line-dot { width: 8px; height: 8px; border-radius: 50%; }

        .chart-stat {
          padding: 8px 11px;
          border: 1px solid #eee5d8;
          border-radius: 8px;
          background: #faf7f1;
          color: #817466;
          font-size: 11px;
        }

        .chart-stat strong { color: #493b31; margin-right: 4px; }

        .chart-insight {
          display: flex;
          align-items: center;
          gap: 9px;
          padding: 12px 14px;
          margin-bottom: 15px;
          border: 1px solid #eadcc6;
          border-radius: 9px;
          background: #faf4e9;
          color: #806b4d;
          font-size: 12px;
        }

        .chart-tooltip {
          min-width: 190px;
          padding: 12px 14px;
          border: 1px solid #e8dfd3;
          border-radius: 10px;
          background: #fffdf8;
          box-shadow: 0 5px 20px #493b3115;
          font-size: 12px;
        }

        .chart-tooltip > strong { display: block; margin-bottom: 8px; color: #493b31; }

        .tooltip-row {
          display: flex;
          align-items: center;
          gap: 7px;
          margin-top: 6px;
          color: #75685c;
        }

        .tooltip-row b { margin-left: auto; color: #493b31; }

        .status-badge {
          display: inline-flex;
          align-items: center;
          padding: 5px 10px;
          border-radius: 20px;
          font-size: 11px;
          font-weight: 650;
          white-space: nowrap;
        }

        .badge-critical { color: #a34c35; background: #f8e5dc; }
        .badge-active { color: #a34c35; background: #f8e5dc; }
        .badge-recovered { color: #637c53; background: #e8efdf; }
        .badge-warning { color: #96713b; background: #f5edda; }
        .badge-neutral { color: #776b60; background: #eee8df; }

        .table-toolbar {
          display: flex;
          align-items: center;
          justify-content: space-between;
          gap: 12px;
          flex-wrap: wrap;
          margin-bottom: 15px;
        }

        .table-toolbar-left, .table-toolbar-right {
          display: flex;
          align-items: center;
          gap: 9px;
          flex-wrap: wrap;
        }

        .search-wrap { position: relative; min-width: 240px; }

        .search-wrap svg {
          position: absolute;
          left: 11px;
          top: 50%;
          transform: translateY(-50%);
          color: #9a8d80;
        }

        .search-input { width: 100%; padding-left: 34px; }
        .table-filter { cursor: pointer; }

        .table-wrapper {
          width: 100%;
          overflow-x: auto;
          border: 1px solid #eee7dd;
          border-radius: 10px;
        }

        table { width: 100%; border-collapse: collapse; text-align: left; white-space: nowrap; }

        th {
          padding: 13px 14px;
          color: #938578;
          font-size: 11px;
          font-weight: 650;
          background: #f8f4ed;
          border-bottom: 1px solid #e9e0d5;
        }

        td {
          padding: 13px 14px;
          color: #55483e;
          font-size: 12px;
          border-bottom: 1px solid #f0eae1;
        }

        tbody tr:hover { background: #fcf9f3; }
        tr:last-child td { border-bottom: none; }

        .table-id { color: #9a8a79; font-weight: 650; }
        .metric-value { font-weight: 700; color: #493b31; }

        .expand-button {
          display: flex;
          align-items: center;
          gap: 5px;
          border: 0;
          background: transparent;
          color: #88745c;
          cursor: pointer;
          font-size: 11px;
        }

        .expanded-row td {
          white-space: normal;
          background: #faf6ef;
          line-height: 1.8;
          color: #75685c;
        }

        .empty-state { padding: 35px; text-align: center; color: #9b8d80; font-size: 13px; }

        .table-note { margin: 0 0 13px; color: #998b7e; font-size: 11px; }

        .acknowledge-button {
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 7px 11px;
          border: 1px solid #d8c7a9;
          border-radius: 8px;
          background: #f5efe5;
          color: #80653f;
          font-size: 11px;
          font-weight: 650;
          cursor: pointer;
        }

        .acknowledge-button:hover { background: #eee3d2; }
        .acknowledge-button:disabled { opacity: .55; cursor: not-allowed; }

        .acknowledged-label {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          padding: 5px 9px;
          border-radius: 20px;
          background: #e8efdf;
          color: #637c53;
          font-size: 11px;
          font-weight: 650;
        }

        .critical-alert-banner {
          display: flex;
          align-items: center;
          gap: 12px;
          padding: 15px 18px;
          margin-bottom: 18px;
          border: 1px solid #e6b8a9;
          border-radius: 11px;
          background: #f9e9e3;
          color: #a34c35;
        }

        .critical-alert-banner strong { display: block; font-size: 13px; margin-bottom: 4px; }
        .critical-alert-banner span { font-size: 12px; color: #93604f; }

        .critical-attention-label {
          display: inline-flex;
          align-items: center;
          gap: 5px;
          margin-right: 8px;
          padding: 5px 8px;
          border-radius: 20px;
          background: #f8e5dc;
          color: #a34c35;
          font-size: 10px;
          font-weight: 700;
          white-space: nowrap;
        }

        .alert-stat-grid {
          display: grid;
          grid-template-columns: repeat(4, minmax(0, 1fr));
          gap: 15px;
          margin-bottom: 20px;
        }

        .alert-stat-card {
          display: flex;
          align-items: center;
          gap: 14px;
          padding: 17px 19px;
          background: #fffdf8;
          border: 1px solid #e9e0d3;
          border-radius: 12px;
          min-width: 0;
        }

        .alert-stat-icon {
          width: 42px;
          height: 42px;
          display: flex;
          align-items: center;
          justify-content: center;
          flex-shrink: 0;
          border-radius: 11px;
          background: #f5efe5;
        }

        .alert-stat-card p { margin: 0 0 6px; color: #948578; font-size: 12px; }
        .alert-stat-card h3 { margin: 0; color: #493b31; font-size: 24px; }

        .alert-stat-card.critical .alert-stat-icon { color: #b45c45; background: #f8e5dc; }
        .alert-stat-card.warning .alert-stat-icon { color: #a17b40; background: #f5edda; }
        .alert-stat-card.recovered .alert-stat-icon { color: #71865e; background: #e8efdf; }
        .alert-stat-card.acknowledged .alert-stat-icon { color: #637c53; background: #e8efdf; }
        .alert-stat-card.unacknowledged .alert-stat-icon { color: #a36f4f; background: #f8e5dc; }

        .alert-row-critical td { background: #fff6f1; }
        .alert-row-critical:hover td { background: #fcece4; }
        .alert-row-unacknowledged td:first-child { border-left: 3px solid #bd654b; }

        .alert-action-message {
          margin: 0 0 13px;
          padding: 10px 13px;
          border: 1px solid #e2d6c5;
          border-radius: 8px;
          background: #f5efe5;
          color: #66533e;
          font-size: 12px;
        }

        .system-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 15px; }

        .system-item {
          padding: 17px;
          background: #f7f2e9;
          border: 1px solid #eee5d8;
          border-radius: 11px;
        }

        .system-item p { margin: 0 0 8px; font-size: 11px; color: #968779; }
        .system-item h4 { margin: 0; font-size: 14px; font-weight: 600; color: #493a30; overflow-wrap: anywhere; }

        .last-updated { color: #958779; font-size: 11px; }

        .error-message {
          display: flex;
          align-items: center;
          gap: 9px;
          margin-bottom: 20px;
          padding: 13px 16px;
          border-radius: 10px;
          background: #f8e5dc;
          color: #963e31;
          font-size: 13px;
        }

        .pagination {
          display: flex;
          align-items: center;
          justify-content: center;
          gap: 18px;
          margin-top: 18px;
          padding-top: 17px;
          border-top: 1px solid #eee6db;
          color: #897c70;
          font-size: 12px;
        }

        .page-button {
          padding: 9px 16px;
          border: 1px solid #e2d6c5;
          border-radius: 8px;
          background: #f5efe5;
          color: #493b31;
          font-size: 12px;
          font-weight: 600;
          cursor: pointer;
        }

        .page-button:disabled { opacity: .4; cursor: not-allowed; }

        .footer {
          padding: 25px 0 5px;
          text-align: center;
          color: #a09284;
          font-size: 11px;
          line-height: 1.8;
        }

        @media(max-width:1200px) {
          .alert-stat-grid { grid-template-columns: repeat(3, minmax(0, 1fr)); }
        }

        @media(max-width:1000px) {
          .metric-grid { grid-template-columns: repeat(2, 1fr); }
          .summary-grid { grid-template-columns: repeat(2, 1fr); }
          .system-grid { grid-template-columns: repeat(2, 1fr); }
          .alert-stat-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
        }

        @media(max-width:600px) {
          .dashboard { padding: 18px 13px; }
          .brand h1 { font-size: 24px; }

          .metric-grid, .summary-grid, .system-grid,
          .monitoring-status-grid, .alert-stat-grid {
            grid-template-columns: 1fr;
          }

          .header { align-items: flex-start; }
          .header-actions { width: 100%; justify-content: flex-start; }

          .health-panel { align-items: flex-start; flex-direction: column; }
          .chart-container { height: 310px; }
          .panel { padding: 15px; }
          .search-wrap { width: 100%; }

          .table-toolbar-left, .table-toolbar-right { width: 100%; }
          .table-filter { flex: 1; }
          .pagination { gap: 10px; }
          .page-button { padding: 8px 11px; }
        }
      `}</style>

      <div className="container">
        {/* HEADER */}
        <header className="header">
          <div className="brand">
            <div className="brand-icon">
              <Activity size={26} />
            </div>

            <div>
              <h1>InfraWatch</h1>
              <p>Infrastructure Monitoring Platform</p>
            </div>
          </div>

          <div className="header-actions">
            <div className="api-status">
              <span className={`api-status-dot ${apiStatusClass}`} />
              API: {apiStatus}
            </div>

            {retryMessage && (
              <div className="retry-status">
                <Clock size={13} />
                {retryMessage}
              </div>
            )}

            <div
              className="live-indicator"
              style={{
                color: monitoringEnabled ? "#637b57" : "#a36f4f",
              }}
            >
              <span
                className="live-dot"
                style={{
                  background: monitoringEnabled ? "#718c60" : "#b47a5c",
                }}
              />

              {monitoringEnabled ? "Live Monitoring" : "Monitoring Paused"}
            </div>

            <div className="monitoring-controls">
              <select
                className="monitoring-select"
                value={selectedSource}
                onChange={(e) => handleSourceChange(e.target.value)}
              >
                <option value="container">Docker Container</option>
                <option value="host">Windows Host</option>
              </select>

              <select
                className="monitoring-select"
                value={intervalSeconds}
                onChange={(e) => setIntervalSeconds(Number(e.target.value))}
              >
                <option value={10}>Every 10 seconds</option>
                <option value={30}>Every 30 seconds</option>
                <option value={60}>Every 60 seconds</option>
              </select>

              <button
                className={`monitoring-button ${monitoringEnabled ? "paused" : ""}`}
                onClick={() => setMonitoringEnabled((previous) => !previous)}
              >
                {monitoringEnabled ? "Pause" : "Start"}
              </button>
            </div>

            <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
              <button
                className="refresh-button"
                onClick={() => collectMetrics(true)}
                disabled={refreshing}
              >
                <RefreshCw size={15} />
                {refreshing ? "Refreshing..." : "Refresh"}
              </button>

              <button
                className="refresh-button"
                onClick={onLogout}
                style={{ background: "#a36f4f" }}
              >
                Sign out
              </button>
            </div>
          </div>
        </header>

        {/* MONITORING STATUS */}
        <div className="monitoring-status-grid">
          <div className="monitoring-status-card">
            <div className="monitoring-status-icon">
              <Activity size={20} color="#71865e" />
            </div>

            <div>
              <p>Dashboard Monitoring</p>
              <h4>{dashboardStatus}</h4>
            </div>
          </div>

          <div className="monitoring-status-card">
            <div className="monitoring-status-icon">
              <Database size={20} color="#9a8058" />
            </div>

            <div>
              <p>Backend API</p>
              <h4>{apiStatus}</h4>
            </div>
          </div>

          <div className="monitoring-status-card">
            <div className="monitoring-status-icon">
              <Server size={20} color="#77866b" />
            </div>

            <div>
              <p>
                {selectedSource === "host"
                  ? "Windows Agent"
                  : "Container Metrics"}
              </p>

              <h4>
                {selectedSource === "host"
                  ? agentStatus
                  : apiStatus === "Connected"
                    ? "Backend Managed"
                    : "Unavailable"}
              </h4>

              {selectedSource === "host" && lastMetricAt && (
                <p>Last report: {Math.floor(agentAge)} seconds ago</p>
              )}
            </div>
          </div>
        </div>

        {error && (
          <div className="error-message">
            <AlertCircle size={16} />
            {error}
          </div>
        )}

        {/* SYSTEM OVERVIEW */}
        <div className="section-heading">
          <div>
            <h2>System Overview as” {sourceName}</h2>
            <p>
              Live performance and reliability monitoring for {sourceName}
            </p>
          </div>

          <span className="last-updated">
            {lastUpdated
              ? `Last updated: ${lastUpdated.toLocaleTimeString()}`
              : "Waiting for data..."}
          </span>
        </div>

        <div className="metric-grid">
          <MetricCard
            title="CPU Usage"
            value={system?.cpu_usage}
            icon={Cpu}
            color="#a36f4f"
            description="Processor utilization"
          />

          <MetricCard
            title="Memory Usage"
            value={system?.memory_usage}
            icon={MemoryStick}
            color="#77866b"
            description="RAM utilization"
          />

          <MetricCard
            title="Disk Usage"
            value={system?.disk_usage}
            icon={HardDrive}
            color="#b59a65"
            description="Storage utilization"
          />
        </div>

        {/* SYSTEM HEALTH */}
        <div className="health-panel">
          <div className="health-left">
            <div className="health-icon">
              <ShieldCheck size={23} />
            </div>

            <div>
              <h3>System Health</h3>
              <p>Based on current CPU, memory and disk usage.</p>
            </div>
          </div>

          <StatusBadge status={healthStatus} />
        </div>

        {/* ALERT SUMMARY */}
        <div className="section-heading">
          <div>
            <h2>Alert Summary</h2>
            <p>Overview of monitoring alerts and collected data</p>
          </div>
        </div>

        <div className="summary-grid">
          <SummaryCard
            title="Total Alerts"
            value={alertSummary.total_alerts}
            icon={AlertTriangle}
            color="#a36f4f"
          />

          <SummaryCard
            title="Active Alerts"
            value={alertSummary.active_alerts}
            icon={AlertCircle}
            color="#b45c45"
          />

          <SummaryCard
            title="Recovered Alerts"
            value={alertSummary.recovered_alerts}
            icon={CheckCircle}
            color="#71865e"
          />

          <SummaryCard
            title="Total Metrics Collected"
            value={totalMetrics}
            icon={Database}
            color="#9a8058"
          />
        </div>

        {/* ANALYTICS COMPONENTS */}
        <Suspense fallback={<div className="empty-state">Loading monitoring analytics...</div>}>
          <PerformanceAnalytics
            source={selectedSource}
            timeRange={timeRange}
          />

          <ProcessMonitoring
            source={selectedSource}
            enabled={monitoringEnabled}
            refreshInterval={intervalSeconds}
          />

          <NetworkMonitoring
            source={selectedSource}
            enabled={monitoringEnabled}
            refreshInterval={intervalSeconds * 1000}
          />
        </Suspense>

        {/* PERFORMANCE HISTORY */}
        <div className="section-heading">
          <div>
            <h2>Performance History as” {sourceName}</h2>
            <p>
              Explore resource utilization and identify monitoring interruptions
            </p>
          </div>

          <select
            className="history-filter"
            value={timeRange}
            onChange={(e) => handleTimeRangeChange(e.target.value)}
          >
            <option value="1h">Last 1 hour</option>
            <option value="6h">Last 6 hours</option>
            <option value="24h">Last 24 hours</option>
            <option value="7d">Last 7 days</option>
            <option value="all">All time</option>
          </select>
        </div>

        <div className="panel">
          <div className="panel-title">
            <div>
              <h3>Resource Utilization</h3>
              <p>Historical CPU, memory and disk performance</p>
            </div>

            <TrendingUp size={21} color="#8c765e" />
          </div>

          <div className="chart-stats">
            <div className="chart-stat">
              <strong>{sortedChartRecords.length}</strong> data samples
            </div>

            <div className="chart-stat">
              <strong>{chartGaps.length}</strong> detected interruptions
            </div>

            <div className="chart-stat">
              <strong>{intervalSeconds}s</strong> selected interval
            </div>
          </div>

          {chartGaps.length > 0 && (
            <div className="chart-insight">
              <WifiOff size={17} />

              <span>
                <strong>
                  {chartGaps.length} monitoring interruption
                  {chartGaps.length > 1 ? "s" : ""} detected.
                </strong>{" "}
                The chart uses actual timestamps, so gaps reflect the time
                when no metrics were received.
              </span>
            </div>
          )}

          <div className="chart-controls">
            {[
              ["cpu_usage", "CPU", "#a36f4f"],
              ["memory_usage", "Memory", "#77866b"],
              ["disk_usage", "Disk", "#b59a65"],
            ].map(([key, label, color]) => (
              <button
                key={key}
                className={`line-toggle ${visibleLines[key] ? "selected" : ""}`}
                onClick={() => toggleLine(key)}
              >
                <span className="line-dot" style={{ background: color }} />
                {label}
              </button>
            ))}
          </div>

          {chartData.length > 0 ? (
            <Suspense fallback={<div className="empty-state">Loading performance chart...</div>}>
              <PerformanceLineChart
                chartData={chartData}
                visibleLines={visibleLines}
                chartTickFormatter={chartTickFormatter}
              />
            </Suspense>
          ) : (
            <div className="empty-state">
              {loading
                ? "Loading performance history..."
                : "No performance history available for this time range."}
            </div>
          )}
        </div>

        {/* ALERT HISTORY */}
        <div className="section-heading">
          <div>
            <h2>Alert History</h2>
            <p>
              Investigate alerts, prioritize critical issues and track acknowledgements
            </p>
          </div>
        </div>

        <div className="panel">
          <div className="panel-title">
            <div>
              <h3>Monitoring Alerts</h3>

              <p>
                {filteredAlerts.length} matching alerts across all pages
                {" Â· "}
                {activeAlerts.length} active alerts
                {" Â· "}
                {alerts.length} total loaded
              </p>
            </div>

            <AlertTriangle size={21} color="#a36f4f" />
          </div>

          {/* CRITICAL ALERT BANNER */}
          {unacknowledgedCriticalAlerts > 0 && (
            <div className="critical-alert-banner">
              <AlertTriangle size={22} />

              <div>
                <strong>
                  {unacknowledgedCriticalAlerts} unacknowledged critical
                  alert{unacknowledgedCriticalAlerts > 1 ? "s" : ""} require
                  attention
                </strong>

                <span>
                  These alerts are prioritized at the top of the alert history.
                  Investigate the issue before acknowledging it.
                </span>
              </div>
            </div>
          )}

          {/* ALERT STATISTICS */}
          <div className="alert-stat-grid">
            <div className="alert-stat-card critical">
              <div className="alert-stat-icon">
                <AlertTriangle size={21} />
              </div>

              <div>
                <p>Critical Active</p>
                <h3>{criticalActiveAlerts}</h3>
              </div>
            </div>

            <div className="alert-stat-card warning">
              <div className="alert-stat-icon">
                <AlertCircle size={21} />
              </div>

              <div>
                <p>Warning Active</p>
                <h3>{warningActiveAlerts}</h3>
              </div>
            </div>

            <div className="alert-stat-card recovered">
              <div className="alert-stat-icon">
                <CheckCircle size={21} />
              </div>

              <div>
                <p>Recovered Critical</p>
                <h3>{recoveredCriticalAlerts}</h3>
              </div>
            </div>

            <div className="alert-stat-card acknowledged">
              <div className="alert-stat-icon">
                <CheckCircle size={21} />
              </div>

              <div>
                <p>Total Acknowledged</p>
                <h3>{acknowledgedAlerts}</h3>
              </div>
            </div>

            <div className="alert-stat-card unacknowledged">
              <div className="alert-stat-icon">
                <AlertCircle size={21} />
              </div>

              <div>
                <p>Total Unacknowledged</p>
                <h3>{unacknowledgedAlerts}</h3>
              </div>
            </div>

            <div className="alert-stat-card acknowledged">
              <div className="alert-stat-icon">
                <CheckCircle size={21} />
              </div>

              <div>
                <p>Acknowledged Active</p>
                <h3>{acknowledgedActiveAlerts}</h3>
              </div>
            </div>

            <div className="alert-stat-card unacknowledged">
              <div className="alert-stat-icon">
                <AlertCircle size={21} />
              </div>

              <div>
                <p>Unacknowledged Active</p>
                <h3>{unacknowledgedActiveAlerts}</h3>
              </div>
            </div>
          </div>

          {/* GLOBAL ALERT FILTERS */}
          <div className="table-toolbar">
            <div className="table-toolbar-left">
              <div className="search-wrap">
                <Search size={15} />

                <input
                  className="search-input"
                  placeholder="Search all alerts by ID, metric, hostname..."
                  value={alertSearch}
                  onChange={(e) =>
                    handleAlertFilterChange(setAlertSearch, e.target.value)
                  }
                />
              </div>
            </div>

            <div className="table-toolbar-right">
              <select
                className="table-filter"
                value={alertStatusFilter}
                onChange={(e) =>
                  handleAlertFilterChange(
                    setAlertStatusFilter,
                    e.target.value
                  )
                }
              >
                <option value="All">All statuses</option>
                <option value="Active">Active ({activeCount})</option>
                <option value="Recovered">
                  Recovered ({recoveredCount})
                </option>
              </select>

              <select
                className="table-filter"
                value={alertSeverityFilter}
                onChange={(e) =>
                  handleAlertFilterChange(
                    setAlertSeverityFilter,
                    e.target.value
                  )
                }
              >
                <option value="All">All severities</option>
                <option value="Critical">Critical</option>
                <option value="Warning">Warning</option>
              </select>

              <select
                className="table-filter"
                value={alertAcknowledgementFilter}
                onChange={(e) =>
                  handleAlertFilterChange(
                    setAlertAcknowledgementFilter,
                    e.target.value
                  )
                }
              >
                <option value="All">All acknowledgements</option>
                <option value="Acknowledged">
                  Acknowledged ({acknowledgedCount})
                </option>
                <option value="Unacknowledged">
                  Unacknowledged ({unacknowledgedCount})
                </option>
              </select>
            </div>
          </div>

          <p className="table-note">
            Search and filters apply to all fetched alert records. Active,
            unacknowledged critical alerts are automatically prioritized.
          </p>

          {alertActionMessage && (
            <div className="alert-action-message">
              {alertActionMessage}
            </div>
          )}

          {/* ALERT TABLE */}
          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>Alert</th>
                  <th>Metric</th>
                  <th>Value</th>
                  <th>Severity</th>
                  <th>Status</th>
                  <th>Acknowledgement</th>
                  <th>Created</th>
                  <th>Details</th>
                  <th>Action</th>
                </tr>
              </thead>

              <tbody>
                {paginatedAlerts.length > 0 ? (
                  paginatedAlerts.map((alert) => {
                    const active = isActive(alert);
                    const critical = isCritical(alert);
                    const acknowledged = isAcknowledged(alert);

                    const needsAttention =
                      active && critical && !acknowledged;

                    return (
                      <Fragment key={alert.id}>
                        <tr
                          className={[
                            needsAttention ? "alert-row-critical" : "",
                            active && !acknowledged
                              ? "alert-row-unacknowledged"
                              : "",
                          ].join(" ")}
                        >
                          <td className="table-id">#{alert.id}</td>

                          <td>{alert.metric_name}</td>

                          <td className="metric-value">
                            {alert.metric_value}%
                          </td>

                          <td>
                            <StatusBadge status={alert.severity} />
                          </td>

                          <td>
                            <StatusBadge status={alert.status} />
                          </td>

                          <td>
                            {acknowledged ? (
                              <span className="acknowledged-label">
                                <CheckCircle size={13} />
                                Acknowledged
                              </span>
                            ) : (
                              <StatusBadge status="Unacknowledged" />
                            )}
                          </td>

                          <td>{formatDate(alert.created_at)}</td>

                          <td>
                            <button
                              className="expand-button"
                              onClick={() =>
                                setExpandedAlert(
                                  expandedAlert === alert.id
                                    ? null
                                    : alert.id
                                )
                              }
                            >
                              {expandedAlert === alert.id ? (
                                <ChevronUp size={14} />
                              ) : (
                                <ChevronDown size={14} />
                              )}

                              {expandedAlert === alert.id ? "Hide" : "View"}
                            </button>
                          </td>

                          <td>
                            {needsAttention && (
                              <span className="critical-attention-label">
                                <AlertTriangle size={12} />
                                Critical
                              </span>
                            )}

                            {active && acknowledged ? (
                              <span className="acknowledged-label">
                                <CheckCircle size={13} />
                                Done
                              </span>
                            ) : active ? (
                              <button
                                className="acknowledge-button"
                                disabled={acknowledgingAlertId !== null}
                                onClick={() =>
                                  handleAcknowledgeAlert(alert.id)
                                }
                              >
                                <CheckCircle size={13} />

                                {acknowledgingAlertId === alert.id
                                  ? "Saving..."
                                  : "Acknowledge"}
                              </button>
                            ) : (
                              <span style={{ color: "#a09284" }}>as”</span>
                            )}
                          </td>
                        </tr>

                        {expandedAlert === alert.id && (
                          <tr className="expanded-row">
                            <td colSpan="9">
                              <strong>Alert message:</strong>{" "}
                              {alert.message || "No message available"}
                              <br />

                              <strong>Hostname:</strong>{" "}
                              {alert.hostname || sourceName}
                              <br />

                              <strong>Created at:</strong>{" "}
                              {formatDate(alert.created_at)}
                              <br />

                              <strong>Severity:</strong>{" "}
                              {alert.severity || "Unknown"}
                              <br />

                              <strong>Status:</strong>{" "}
                              {alert.status || "Unknown"}
                              <br />

                              <strong>Acknowledgement:</strong>{" "}
                              {acknowledged
                                ? "Acknowledged"
                                : "Not acknowledged"}
                              <br />

                              {acknowledged && (
                                <>
                                  <strong>Acknowledged by:</strong>{" "}
                                  {alert.acknowledged_by || "Unknown"}
                                  <br />

                                  <strong>Acknowledged at:</strong>{" "}
                                  {formatDate(alert.acknowledged_at)}
                                </>
                              )}
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })
                ) : (
                  <tr>
                    <td colSpan="9" className="empty-state">
                      No alerts match the selected filters.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            page={effectiveAlertsPage}
            totalPages={alertsTotalPages}
            loading={false}
            onPrevious={() => {
              setAlertsPage((page) => Math.max(1, page - 1));
              setExpandedAlert(null);
            }}
            onNext={() => {
              setAlertsPage((page) =>
                Math.min(alertsTotalPages, page + 1)
              );
              setExpandedAlert(null);
            }}
          />
        </div>

               {/* EMAIL HISTORY */}
        <div className="section-heading">
          <div>
            <h2>Email Notification History</h2>
            <p>Record of alert emails sent by InfraWatch</p>
          </div>
        </div>

        <div className="panel">
          <div className="panel-title">
            <div>
              <h3>Recent Email Notifications</h3>
              <p>
                Latest {emailHistory.length} notification records
              </p>
            </div>

            <Mail size={21} color="#8c765e" />
          </div>

          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>ID</th>
                  <th>Hostname</th>
                  <th>Metric</th>
                  <th>Value</th>
                  <th>Severity</th>
                  <th>Recipient</th>
                  <th>Status</th>
                  <th>Sent At</th>
                  <th>Error</th>
                </tr>
              </thead>

              <tbody>
                {emailHistory.length > 0 ? (
                  emailHistory.map((email) => (
                    <tr key={email.id}>
                      <td className="table-id">#{email.id}</td>

                      <td>{email.hostname || "N/A"}</td>

                      <td>{email.metric_name || "N/A"}</td>

                      <td className="metric-value">
                        {email.metric_value != null
                          ? `${Number(email.metric_value).toFixed(2)}%`
                          : "N/A"}
                      </td>

                      <td>
                        <StatusBadge status={email.severity} />
                      </td>

                      <td>{email.recipient || "N/A"}</td>

                      <td>
                        <StatusBadge status={email.status} />
                      </td>

                      <td>{formatDate(email.sent_at)}</td>

                      <td>{email.error_message || "—"}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan="9" className="empty-state">
                      No email notifications recorded yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
        {/* ALERT SETTINGS */}
        <Suspense fallback={<div className="empty-state">Loading alert settings...</div>}>
          <AlertSettings onSettingsLoaded={setAlertSettings} />
        </Suspense>

        {/* SYSTEM INFORMATION */}
        <div className="section-heading">
          <div>
            <h2>System Information as” {sourceName}</h2>
            <p>Details about the selected monitored machine</p>
          </div>
        </div>

        <div className="panel">
          <div className="panel-title">
            <div>
              <h3>Machine Details</h3>
              <p>Current {sourceName} configuration</p>
            </div>

            <Server size={21} color="#8c765e" />
          </div>

          <div className="system-grid">
            {systemInfo.map((item) => (
              <div className="system-item" key={item.label}>
                <p>{item.label}</p>
                <h4>{item.value}</h4>
              </div>
            ))}
          </div>
        </div>

        {/* METRICS HISTORY */}
        <div className="section-heading">
          <div>
            <h2>Metrics History as” {sourceName}</h2>
            <p>Browse previously collected system performance records</p>
          </div>
        </div>

        <div className="panel">
          <div className="panel-title">
            <div>
              <h3>Collected Metrics</h3>
              <p>
                {totalMetrics} total records
                {" Â· "}
                {filteredMetrics.length} matching on this page
              </p>
            </div>

            <Clock size={21} color="#8c765e" />
          </div>

          <div className="table-toolbar">
            <div className="table-toolbar-left">
              <div className="search-wrap">
                <Search size={15} />

                <input
                  className="search-input"
                  placeholder="Search hostname or record ID..."
                  value={metricsSearch}
                  onChange={(e) => setMetricsSearch(e.target.value)}
                />
              </div>
            </div>

            <div className="table-toolbar-right">
              <select
                className="table-filter"
                value={metricsFilter}
                onChange={(e) => setMetricsFilter(e.target.value)}
              >
                <option value="All">All metrics</option>
                <option value="High CPU">High CPU</option>
                <option value="High Memory">High Memory</option>
                <option value="High Disk">High Disk</option>
              </select>
            </div>
          </div>

          <p className="table-note">
            Metrics search and filters apply to the currently loaded page.
          </p>

          <div className="table-wrapper">
            <table>
              <thead>
                <tr>
                  <th>Record</th>
                  <th>Hostname</th>
                  <th>CPU Usage</th>
                  <th>Memory Usage</th>
                  <th>Disk Usage</th>
                  <th>Recorded At</th>
                </tr>
              </thead>

              <tbody>
                {filteredMetrics.length > 0 ? (
                  filteredMetrics.map((item) => (
                    <tr key={item.id}>
                      <td className="table-id">#{item.id}</td>
                      <td>{item.hostname}</td>

                      <td className="metric-value">
                        {Number(item.cpu_usage).toFixed(1)}%
                      </td>

                      <td className="metric-value">
                        {Number(item.memory_usage).toFixed(1)}%
                      </td>

                      <td className="metric-value">
                        {Number(item.disk_usage).toFixed(1)}%
                      </td>

                      <td>{formatDate(item.recorded_at)}</td>
                    </tr>
                  ))
                ) : (
                  <tr>
                    <td colSpan="6" className="empty-state">
                      No metric records match the selected filters on this page.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>

          <Pagination
            page={metricsPage}
            totalPages={metricsTotalPages}
            loading={metricsPageLoading}
            onPrevious={() => loadMetricsPage(metricsPage - 1)}
            onNext={() => loadMetricsPage(metricsPage + 1)}
          />
        </div>

        {/* FOOTER */}
        <footer className="footer">
          InfraWatch Â· Infrastructure Monitoring & Reliability Platform
          <br />
          Monitoring source: {sourceName}
          <br />
          Automatic monitoring interval:{" "}
          {monitoringEnabled
            ? `${intervalSeconds} seconds`
            : "Paused"}
        </footer>
      </div>
    </div>
  );
}


// ADMIN LOGIN SCREEN
function LoginScreen({ onLogin, onBack }) {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  const handleSubmit = async (event) => {
    event.preventDefault();

    if (!username.trim() || !password) {
      setError("Please enter your username and password.");
      return;
    }

    setLoading(true);
    setError("");

    try {
      await onLogin(username.trim(), password);
    } catch (err) {
      setError(
        err.response?.data?.detail ||
        "Unable to sign in. Please check your credentials or backend connection."
      );
    } finally {
      setLoading(false);
    }
  };

  return (
    <div style={{
      minHeight: "100vh",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      padding: "24px",
      background: "#f2eee6",
      fontFamily: "Arial, sans-serif",
      color: "#493b31"
    }}>
      <div style={{
        width: "100%",
        maxWidth: "420px",
        padding: "38px",
        background: "#fffdf8",
        border: "1px solid #e9e0d3",
        borderRadius: "16px",
        boxShadow: "0 15px 45px rgba(73,59,49,0.08)"
      }}>
        <div style={{
          display: "flex",
          alignItems: "center",
          gap: "12px",
          marginBottom: "28px"
        }}>
          <div style={{
            width: "46px",
            height: "46px",
            borderRadius: "12px",
            background: "#71865e",
            color: "white",
            display: "flex",
            alignItems: "center",
            justifyContent: "center"
          }}>
            <Activity size={25} />
          </div>

          <div>
            <h1 style={{ margin: 0, fontSize: "24px" }}>InfraWatch</h1>
            <p style={{
              margin: "5px 0 0",
              color: "#948578",
              fontSize: "12px"
            }}>
              Infrastructure Monitoring Platform
            </p>
          </div>
        </div>

        <h2 style={{ fontSize: "21px", marginBottom: "8px" }}>
          Admin Sign In
        </h2>

        <p style={{
          color: "#948578",
          fontSize: "13px",
          marginBottom: "25px"
        }}>
          Sign in to access your monitoring dashboard.
        </p>

        <form onSubmit={handleSubmit}>
          <label style={{
            display: "block",
            fontSize: "13px",
            fontWeight: 600,
            marginBottom: "8px"
          }}>
            Username
          </label>

          <input
            type="text"
            autoComplete="username"
            value={username}
            onChange={(event) => setUsername(event.target.value)}
            placeholder="Enter admin username"
            required
            style={{
              width: "100%",
              boxSizing: "border-box",
              padding: "13px",
              border: "1px solid #e2d6c5",
              borderRadius: "9px",
              marginBottom: "18px",
              fontSize: "14px",
              background: "#fff"
            }}
          />

          <label style={{
            display: "block",
            fontSize: "13px",
            fontWeight: 600,
            marginBottom: "8px"
          }}>
            Password
          </label>

          <input
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            placeholder="Enter admin password"
            required
            style={{
              width: "100%",
              boxSizing: "border-box",
              padding: "13px",
              border: "1px solid #e2d6c5",
              borderRadius: "9px",
              marginBottom: "18px",
              fontSize: "14px",
              background: "#fff"
            }}
          />

          {error && (
            <div role="alert" style={{
              padding: "11px",
              marginBottom: "16px",
              borderRadius: "8px",
              background: "#fff0ed",
              color: "#b54135",
              fontSize: "13px"
            }}>
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            style={{
              width: "100%",
              padding: "13px",
              border: 0,
              borderRadius: "9px",
              background: loading ? "#9b9b86" : "#71865e",
              color: "white",
              fontWeight: 600,
              fontSize: "14px",
              cursor: loading ? "not-allowed" : "pointer"
            }}
          >
            {loading ? "Signing in..." : "Sign In"}
          </button>
        </form>
        {onBack && (
          <button
            type="button"
            onClick={onBack}
            style={{
              width: "100%",
              marginTop: "16px",
              padding: "11px",
              border: "1px solid #e2d6c5",
              borderRadius: "9px",
              background: "transparent",
              color: "#71865e",
              fontWeight: 600,
              cursor: "pointer"
            }}
          >
            Back to Home
          </button>
        )}

        <p style={{
          marginTop: "25px",
          textAlign: "center",
          color: "#a39789",
          fontSize: "11px"
        }}>
          Authorized administrators only
        </p>
      </div>
    </div>
  );
}


// APPLICATION AUTHENTICATION WRAPPER

function App() {
  const TOKEN_KEY = "infrawatch_access_token";
  const EXPIRY_KEY = "infrawatch_token_expires_at";

  const [authenticated, setAuthenticated] = useState(() => {
    const token = sessionStorage.getItem(TOKEN_KEY);
    const expiresAt = Number(sessionStorage.getItem(EXPIRY_KEY));

    if (!token || !expiresAt || Date.now() >= expiresAt) {
      sessionStorage.removeItem(TOKEN_KEY);
      sessionStorage.removeItem(EXPIRY_KEY);
      return false;
    }

    return true;
  });

  const [view, setView] = useState("landing");

  useEffect(() => {
    const handleUnauthorized = () => {
      sessionStorage.removeItem(TOKEN_KEY);
      sessionStorage.removeItem(EXPIRY_KEY);
      setAuthenticated(false);
      setView("landing");
    };

    window.addEventListener(
      "infrawatch:unauthorized",
      handleUnauthorized
    );

    return () => {
      window.removeEventListener(
        "infrawatch:unauthorized",
        handleUnauthorized
      );
    };
  }, []);

  // Automatically log out when the JWT expires.
  useEffect(() => {
    if (!authenticated) return;

    const expiresAt = Number(sessionStorage.getItem(EXPIRY_KEY));

    const handleExpiry = () => {
      sessionStorage.removeItem(TOKEN_KEY);
      sessionStorage.removeItem(EXPIRY_KEY);
      setAuthenticated(false);
      setView("landing");
    };

    const delay =
      Number.isFinite(expiresAt) && expiresAt > Date.now()
        ? expiresAt - Date.now()
        : 0;

    const timeout = window.setTimeout(handleExpiry, delay);

    return () => window.clearTimeout(timeout);
  }, [authenticated]);

  const handleLogin = async (username, password) => {
    const response = await axios.post(
      `${API}/auth/login`,
      { username, password },
      { timeout: 10000 }
    );

    const token = response.data?.access_token;
    const expiresIn = Number(response.data?.expires_in);

    if (!token || !Number.isFinite(expiresIn) || expiresIn <= 0) {
      throw new Error("Invalid login response or token expiry.");
    }

    const expiresAt = Date.now() + expiresIn * 1000;

    sessionStorage.setItem(TOKEN_KEY, token);
    sessionStorage.setItem(EXPIRY_KEY, String(expiresAt));

    setAuthenticated(true);
  };

  const handleLogout = () => {
    sessionStorage.removeItem(TOKEN_KEY);
    sessionStorage.removeItem(EXPIRY_KEY);
    setAuthenticated(false);
    setView("landing");
  };

  if (authenticated) {
    return <Dashboard onLogout={handleLogout} />;
  }

  if (view === "demo") {
    return (
      <Suspense fallback={<div style={{ padding: "40px" }}>Loading demo dashboard...</div>}>
        <DemoDashboard
          onBack={() => setView("landing")}
          onAdminLogin={() => setView("login")}
        />
      </Suspense>
    );
  }

  if (view === "login") {
    return (
      <LoginScreen
        onLogin={handleLogin}
        onBack={() => setView("landing")}
      />
    );
  }

  return (
    <LandingScreen
      onExploreDemo={() => setView("demo")}
      onAdminLogin={() => setView("login")}
    />
  );
}
export default App;




