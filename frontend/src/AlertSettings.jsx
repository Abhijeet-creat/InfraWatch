
import { useEffect, useState } from "react";
import api, { API } from "./api";


const defaultSettings = {
  cpu_warning: 70,
  cpu_critical: 85,
  memory_warning: 80,
  memory_critical: 90,
  disk_warning: 75,
  disk_critical: 90,
  email_enabled: false,
};

function AlertSettings({ onSettingsLoaded }) {
  const [settings, setSettings] = useState(defaultSettings);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [messageType, setMessageType] = useState("");

  // LOAD ALERT SETTINGS
  useEffect(() => {
    let cancelled = false;

    const loadSettings = async () => {
      try {
        const response = await api.get(`${API}/alert-settings`, {
          timeout: 10000,
        });

        if (cancelled) return;

        const loadedSettings = {
          cpu_warning: response.data.cpu_warning,
          cpu_critical: response.data.cpu_critical,
          memory_warning: response.data.memory_warning,
          memory_critical: response.data.memory_critical,
          disk_warning: response.data.disk_warning,
          disk_critical: response.data.disk_critical,
          email_enabled: response.data.email_enabled,
        };

        setSettings(loadedSettings);
        onSettingsLoaded?.(loadedSettings);
        setMessage("");
      } catch (error) {
        if (cancelled) return;

        console.error("Alert settings loading error:", error);
        setMessage("Unable to load alert settings. Please refresh.");
        setMessageType("error");
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    };

    loadSettings();

    return () => {
      cancelled = true;
    };
  }, [onSettingsLoaded]);

  // HANDLE INPUT CHANGES
  const handleChange = (e) => {
    const { name, value } = e.target;

    setSettings((previous) => ({
      ...previous,
      [name]: value,
    }));

    setMessage("");
  };

  // TOGGLE EMAIL NOTIFICATIONS
  const handleToggle = () => {
    setSettings((previous) => ({
      ...previous,
      email_enabled: !previous.email_enabled,
    }));

    setMessage("");
  };

  // SAVE ALERT SETTINGS
  const handleSave = async (e) => {
    e.preventDefault();

    const metrics = [
      ["CPU", "cpu_warning", "cpu_critical"],
      ["Memory", "memory_warning", "memory_critical"],
      ["Disk", "disk_warning", "disk_critical"],
    ];

    for (const [name, warningKey, criticalKey] of metrics) {
      const warning = Number(settings[warningKey]);
      const critical = Number(settings[criticalKey]);

      if (
        !Number.isFinite(warning) ||
        !Number.isFinite(critical) ||
        warning < 0 ||
        warning > 100 ||
        critical < 0 ||
        critical > 100 ||
        warning >= critical
      ) {
        setMessage(
          `${name}: Warning must be lower than Critical, and both must be between 0 and 100.`
        );
        setMessageType("error");
        return;
      }
    }

    setSaving(true);
    setMessage("");

    try {
      const payload = {
        cpu_warning: Number(settings.cpu_warning),
        cpu_critical: Number(settings.cpu_critical),
        memory_warning: Number(settings.memory_warning),
        memory_critical: Number(settings.memory_critical),
        disk_warning: Number(settings.disk_warning),
        disk_critical: Number(settings.disk_critical),
        email_enabled: settings.email_enabled,
      };

      const response = await api.put(
        `${API}/alert-settings`,
        payload,
        { timeout: 10000 }
      );

      const savedSettings = {
        cpu_warning: response.data.cpu_warning ?? payload.cpu_warning,
        cpu_critical: response.data.cpu_critical ?? payload.cpu_critical,
        memory_warning: response.data.memory_warning ?? payload.memory_warning,
        memory_critical:
          response.data.memory_critical ?? payload.memory_critical,
        disk_warning: response.data.disk_warning ?? payload.disk_warning,
        disk_critical: response.data.disk_critical ?? payload.disk_critical,
        email_enabled: response.data.email_enabled ?? payload.email_enabled,
      };

      setSettings(savedSettings);
      onSettingsLoaded?.(savedSettings);

      setMessage("Alert settings saved successfully!");
      setMessageType("success");
    } catch (error) {
      console.error("Alert settings saving error:", error);

      setMessage(
        error.response?.data?.detail?.[0]?.msg ||
          error.response?.data?.message ||
          "Unable to save settings. Please check your API connection."
      );

      setMessageType("error");
    } finally {
      setSaving(false);
    }
  };

  // STYLES
  const inputStyle = {
    width: "100%",
    padding: "11px",
    border: "1px solid #ded3c2",
    borderRadius: "8px",
    background: "#fffdf8",
    color: "#321a18",
    fontSize: "14px",
    outline: "none",
    boxSizing: "border-box",
  };

  const labelStyle = {
    display: "block",
    marginBottom: "7px",
    fontSize: "13px",
    color: "#75645a",
  };

  const fieldStyle = {
    display: "grid",
    gridTemplateColumns: "1fr 1fr",
    gap: "14px",
    marginBottom: "18px",
  };

  if (loading) {
    return (
      <p style={{ color: "#75645a" }}>
        Loading alert settings...
      </p>
    );
  }

  return (
    <section
      style={{
        background: "#f8f5ee",
        border: "1px solid #e6ddcf",
        borderRadius: "14px",
        padding: "24px",
        color: "#321a18",
        marginTop: "24px",
      }}
    >
      <div style={{ marginBottom: "22px" }}>
        <h2 style={{ fontSize: "20px", margin: "0 0 6px" }}>
          Alert Settings
        </h2>

        <p style={{ color: "#75645a", fontSize: "13px", margin: 0 }}>
          Configure warning and critical thresholds for system resources.
        </p>
      </div>

      <form onSubmit={handleSave}>
        {[
          {
            name: "CPU",
            warning: "cpu_warning",
            critical: "cpu_critical",
          },
          {
            name: "Memory",
            warning: "memory_warning",
            critical: "memory_critical",
          },
          {
            name: "Disk",
            warning: "disk_warning",
            critical: "disk_critical",
          },
        ].map((metric) => (
          <div key={metric.name} style={{ marginBottom: "22px" }}>
            <h3 style={{ fontSize: "15px", marginBottom: "12px" }}>
              {metric.name} Thresholds
            </h3>

            <div style={fieldStyle}>
              <div>
                <label style={labelStyle}>Warning (%)</label>

                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  name={metric.warning}
                  value={settings[metric.warning]}
                  onChange={handleChange}
                  required
                  style={inputStyle}
                />
              </div>

              <div>
                <label style={labelStyle}>Critical (%)</label>

                <input
                  type="number"
                  min="0"
                  max="100"
                  step="0.1"
                  name={metric.critical}
                  value={settings[metric.critical]}
                  onChange={handleChange}
                  required
                  style={inputStyle}
                />
              </div>
            </div>
          </div>
        ))}

        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "16px 0",
            borderTop: "1px solid #e6ddcf",
            borderBottom: "1px solid #e6ddcf",
            marginBottom: "20px",
            gap: "15px",
          }}
        >
          <div>
            <h3 style={{ fontSize: "14px", margin: "0 0 4px" }}>
              Email Notifications
            </h3>

            <p style={{ color: "#75645a", fontSize: "12px", margin: 0 }}>
              Receive emails for critical alerts.
            </p>
          </div>

          <button
            type="button"
            onClick={handleToggle}
            style={{
              padding: "8px 15px",
              border: "none",
              borderRadius: "20px",
              cursor: "pointer",
              background: settings.email_enabled ? "#526b50" : "#b9aaa0",
              color: "white",
              fontWeight: "600",
            }}
          >
            {settings.email_enabled ? "Enabled" : "Disabled"}
          </button>
        </div>

        {message && (
          <p
            style={{
              fontSize: "13px",
              color: messageType === "error" ? "#b34c3c" : "#526b50",
              marginBottom: "15px",
            }}
          >
            {message}
          </p>
        )}

        <button
          type="submit"
          disabled={saving}
          style={{
            background: "#765044",
            color: "#fff",
            border: "none",
            borderRadius: "8px",
            padding: "12px 20px",
            cursor: saving ? "not-allowed" : "pointer",
            opacity: saving ? 0.7 : 1,
            fontWeight: "600",
          }}
        >
          {saving ? "Saving..." : "Save Settings"}
        </button>
      </form>
    </section>
  );
}

export default AlertSettings;

