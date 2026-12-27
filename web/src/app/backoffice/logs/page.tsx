"use client";

import { useState, useEffect, useCallback, Fragment } from "react";
import { useRouter } from "next/navigation";
import { getApiBaseUrl } from "@/lib/api";

interface LogEntry {
  id: string;
  username: string;
  docNum: string;
  startSeq: number;
  quantity: number;
  ipAddress: string | null;
  generatedAt: string;
}

interface AuthLogEntry {
  id: string;
  actorUsername: string;
  action: string;
  resource: string;
  resourceId: string | null;
  ipAddress: string | null;
  userAgent: string | null;
  details: string | null;
  loggedAt: string;
}

interface TransactionLogEntry {
  id: number;
  category: string;
  action: string;
  status: string;
  ipAddress?: string;
  message: string;
  details: string | null;
  triggeredBy: string;
  eventId?: number | null;
  severity?: string | null;
  actorUsername?: string | null;
  targetUsername?: string | null;
  shippedToCiam?: boolean;
  shippedAt?: string | null;
  createdAt: string;
}

const EVENT_ID_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "", label: "Event ID ทั้งหมด" },
  { value: "4624", label: "4624 — Login Success" },
  { value: "4625", label: "4625 — Login Failed" },
  { value: "4634", label: "4634 — Manual Logout" },
  { value: "4647", label: "4647 — Idle Timeout" },
  { value: "4648", label: "4648 — OIDC / SSO Login" },
  { value: "4719", label: "4719 — Settings / Policy Changed" },
  { value: "4720", label: "4720 — User Created / Provisioned" },
  { value: "4722", label: "4722 — User Enabled" },
  { value: "4723", label: "4723 — Password Self-Changed" },
  { value: "4724", label: "4724 — Admin Password Reset" },
  { value: "4725", label: "4725 — User Disabled" },
  { value: "4726", label: "4726 — User Deleted" },
  { value: "4728", label: "4728 — Role Changed" },
  { value: "4738", label: "4738 — User Profile Updated" },
  { value: "4740", label: "4740 — Lockout / Bot Defense" },
  { value: "5105", label: "5105 — Blueprint Viewed / Exported" },
  { value: "5301", label: "5301 — CIAM Directory Sync" },
  { value: "5601", label: "5601 — Break-Glass Toggle" },
  { value: "5602", label: "5602 — Data / Report Export" },
  { value: "5603", label: "5603 — Spoke App Event" },
];

const CATEGORY_OPTIONS: Array<{ value: string; label: string }> = [
  { value: "", label: "ทุกหมวดหมู่" },
  { value: "auth", label: "auth" },
  { value: "ciam_sso", label: "ciam_sso" },
  { value: "identity", label: "identity" },
  { value: "system_setting", label: "system_setting" },
  { value: "security_break_glass", label: "security_break_glass" },
  { value: "security_bot_defense", label: "security_bot_defense" },
  { value: "system_blueprint", label: "system_blueprint" },
  { value: "spoke_app", label: "spoke_app" },
];

export default function LogsPage() {
  const router = useRouter();
  const [session, setSession] = useState<{ username: string; role?: string } | null>(null);
  const [activeTab, setActiveTab] = useState<"QR" | "AUTH" | "CIAM">("CIAM");
  const [qrLogs, setQrLogs] = useState<LogEntry[]>([]);
  const [authLogs, setAuthLogs] = useState<AuthLogEntry[]>([]);
  const [ciamLogs, setCiamLogs] = useState<TransactionLogEntry[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");

  // Filters & Expandable Drawer for v2.20.0 Audit Explorer
  const [searchTerm, setSearchTerm] = useState("");
  const [filterEventId, setFilterEventId] = useState("");
  const [filterCategory, setFilterCategory] = useState("");
  const [filterSeverity, setFilterSeverity] = useState("");
  const [filterStatus, setFilterStatus] = useState("");
  const [expandedRowId, setExpandedRowId] = useState<number | null>(null);
  const [isExporting, setIsExporting] = useState(false);

  useEffect(() => {
    const stored = sessionStorage.getItem("bo_session");
    if (!stored) {
      router.replace("/backoffice");
      return;
    }
    try {
      const s = JSON.parse(stored);
      if (s.role !== "SYSTEM_ADMIN") {
        const fallbackRoute =
          s.role === "QR_GENERATOR"
            ? "/backoffice/generate"
            : s.role === "CRM_MANAGER"
              ? "/backoffice/crm"
              : s.role === "IMAGE_EDITOR"
                ? "/backoffice/product-images"
                : "/backoffice/checker";
        router.replace(fallbackRoute);
        return;
      }
      setSession(s);
    } catch {
      router.replace("/backoffice");
    }
  }, [router]);

  const buildFilterQuery = useCallback(() => {
    const qs = new URLSearchParams();
    qs.set("limit", "200");
    if (filterEventId) qs.set("event_id", filterEventId);
    if (filterCategory) qs.set("category", filterCategory);
    if (filterSeverity) qs.set("severity", filterSeverity);
    if (filterStatus) qs.set("status", filterStatus);
    if (searchTerm.trim()) qs.set("search", searchTerm.trim());
    return qs.toString();
  }, [filterEventId, filterCategory, filterSeverity, filterStatus, searchTerm]);

  const loadLogs = useCallback(() => {
    if (!session) return;
    setIsLoading(true);
    setError("");
    const token = sessionStorage.getItem("bo_token") || "";
    const endpoint =
      activeTab === "QR"
        ? "logs?limit=100"
        : activeTab === "AUTH"
          ? "auth-logs?limit=100"
          : `transaction-logs?${buildFilterQuery()}`;

    fetch(`${getApiBaseUrl()}/backoffice/${endpoint}`, {
      headers: {
        Authorization: `Bearer ${token}`,
      },
    })
      .then((r) => {
        if (r.status === 401 || r.status === 403) {
          sessionStorage.clear();
          router.replace("/backoffice");
          throw new Error("Unauthorized");
        }
        return r.json();
      })
      .then((data) => {
        if (activeTab === "QR") {
          setQrLogs(data.logs || []);
        } else if (activeTab === "AUTH") {
          setAuthLogs(data.logs || []);
        } else {
          setCiamLogs(data.logs || []);
        }
      })
      .catch(() => setError("ไม่สามารถโหลดประวัติได้"))
      .finally(() => setIsLoading(false));
  }, [session, router, activeTab, buildFilterQuery]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  const handleExport = async (format: "csv" | "json" | "cef") => {
    setIsExporting(true);
    setError("");
    try {
      const token = sessionStorage.getItem("bo_token") || "";
      const qs = new URLSearchParams(buildFilterQuery());
      qs.set("format", format);
      const res = await fetch(`${getApiBaseUrl()}/backoffice/transaction-logs/export?${qs.toString()}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") || "";
      const filenameMatch = disposition.match(/filename="([^"]+)"/);
      const filename =
        filenameMatch?.[1] || `ProRegis_Audit_Logs.${format === "json" ? "json" : format}`;

      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setError(`ไม่สามารถส่งออกไฟล์ ${format.toUpperCase()} ได้`);
    } finally {
      setIsExporting(false);
    }
  };

  const formatDate = (dateStr?: string | null) => {
    if (!dateStr) return "-";
    return new Date(dateStr).toLocaleString("th-TH", {
      day: "2-digit",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  };

  const formatPrettyJson = (raw: string | null) => {
    if (!raw) return "{}";
    try {
      return JSON.stringify(JSON.parse(raw), null, 2);
    } catch {
      return raw;
    }
  };

  const severityBadgeClass = (sev?: string | null) => {
    switch ((sev || "INFO").toUpperCase()) {
      case "CRITICAL":
        return "bg-rose-100 text-rose-800 border-rose-300";
      case "HIGH":
        return "bg-orange-100 text-orange-800 border-orange-300";
      case "MEDIUM":
        return "bg-amber-100 text-amber-800 border-amber-300";
      case "LOW":
        return "bg-sky-100 text-sky-800 border-sky-200";
      default:
        return "bg-slate-100 text-slate-700 border-slate-200";
    }
  };

  if (!session) return null;

  const activeCount =
    activeTab === "QR"
      ? qrLogs.length
      : activeTab === "AUTH"
        ? authLogs.length
        : ciamLogs.length;

  return (
    <div className="max-w-6xl mx-auto space-y-6 animate-success">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="font-bold text-2xl text-primary">ประวัติบันทึกการทำงาน (Audit Log Explorer)</h2>
          <p className="text-sm text-on-surface-variant">
            ตรวจสอบเหตุการณ์ความปลอดภัยมาตรฐาน Windows-Aligned Event ID (v2.20.0) และสถานะซิงก์ Central IAM
          </p>
        </div>
        <div className="text-sm text-on-surface-variant font-bold">
          {!isLoading && <span>{activeCount} รายการ</span>}
        </div>
      </div>

      {/* Tab Selector */}
      <div className="flex gap-2 p-1 bg-slate-100 border border-outline-variant rounded-xl max-w-lg select-none">
        <button
          type="button"
          onClick={() => setActiveTab("CIAM")}
          className={`flex-grow py-2 px-3 text-xs font-bold rounded-lg transition-all cursor-pointer ${
            activeTab === "CIAM"
              ? "bg-secondary text-white shadow-sm"
              : "text-slate-600 hover:text-primary"
          }`}
        >
          Security & Central IAM (v2.20)
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("AUTH")}
          className={`flex-grow py-2 px-3 text-xs font-bold rounded-lg transition-all cursor-pointer ${
            activeTab === "AUTH"
              ? "bg-secondary text-white shadow-sm"
              : "text-slate-600 hover:text-primary"
          }`}
        >
          ประวัติการล็อกอิน (Auth)
        </button>
        <button
          type="button"
          onClick={() => setActiveTab("QR")}
          className={`flex-grow py-2 px-3 text-xs font-bold rounded-lg transition-all cursor-pointer ${
            activeTab === "QR"
              ? "bg-secondary text-white shadow-sm"
              : "text-slate-600 hover:text-primary"
          }`}
        >
          ประวัติสร้างคิวอาร์ (QR)
        </button>
      </div>

      {/* Filter & Export Bar (Security & Central IAM Tab) */}
      {activeTab === "CIAM" && (
        <div className="bg-white border border-outline-variant/60 rounded-2xl p-4 shadow-xs space-y-3">
          <div className="grid grid-cols-1 md:grid-cols-5 gap-2.5">
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="ค้นหาข้อความ, ผู้ใช้, IP..."
              className="h-10 px-3 border border-outline-variant/60 rounded-xl text-xs bg-surface-container-low focus:outline-none focus:border-secondary"
            />
            <select
              value={filterEventId}
              onChange={(e) => setFilterEventId(e.target.value)}
              className="h-10 px-2.5 border border-outline-variant/60 rounded-xl text-xs bg-surface-container-low focus:outline-none focus:border-secondary"
            >
              {EVENT_ID_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <select
              value={filterCategory}
              onChange={(e) => setFilterCategory(e.target.value)}
              className="h-10 px-2.5 border border-outline-variant/60 rounded-xl text-xs bg-surface-container-low focus:outline-none focus:border-secondary"
            >
              {CATEGORY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
            <select
              value={filterSeverity}
              onChange={(e) => setFilterSeverity(e.target.value)}
              className="h-10 px-2.5 border border-outline-variant/60 rounded-xl text-xs bg-surface-container-low focus:outline-none focus:border-secondary"
            >
              <option value="">ทุกระดับ Severity</option>
              <option value="INFO">INFO</option>
              <option value="LOW">LOW</option>
              <option value="MEDIUM">MEDIUM</option>
              <option value="HIGH">HIGH</option>
              <option value="CRITICAL">CRITICAL</option>
            </select>
            <select
              value={filterStatus}
              onChange={(e) => setFilterStatus(e.target.value)}
              className="h-10 px-2.5 border border-outline-variant/60 rounded-xl text-xs bg-surface-container-low focus:outline-none focus:border-secondary"
            >
              <option value="">ทุกสถานะ</option>
              <option value="success">success</option>
              <option value="info">info</option>
              <option value="warning">warning</option>
              <option value="failed">failed</option>
            </select>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <button
              type="button"
              onClick={() => {
                setSearchTerm("");
                setFilterEventId("");
                setFilterCategory("");
                setFilterSeverity("");
                setFilterStatus("");
              }}
              className="h-9 px-3 rounded-lg border border-outline-variant/60 text-[11px] font-bold text-slate-600 hover:text-primary cursor-pointer"
            >
              ล้างตัวกรอง
            </button>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={isExporting}
                onClick={() => handleExport("csv")}
                className="h-9 px-3.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 disabled:opacity-60 text-white text-[11px] font-bold cursor-pointer"
              >
                Export CSV
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={() => handleExport("json")}
                className="h-9 px-3.5 rounded-lg bg-sky-600 hover:bg-sky-700 disabled:opacity-60 text-white text-[11px] font-bold cursor-pointer"
              >
                Export JSON (ECS)
              </button>
              <button
                type="button"
                disabled={isExporting}
                onClick={() => handleExport("cef")}
                className="h-9 px-3.5 rounded-lg bg-slate-800 hover:bg-slate-900 disabled:opacity-60 text-white text-[11px] font-bold cursor-pointer"
              >
                Export CEF
              </button>
            </div>
          </div>
        </div>
      )}

      {isLoading ? (
        <div className="flex justify-center py-20">
          <div className="w-10 h-10 border-4 border-secondary border-t-transparent rounded-full animate-spin" />
        </div>
      ) : error ? (
        <div className="flex items-center gap-2 p-4 bg-error/10 rounded-xl border border-error/20">
          <span className="material-symbols-outlined text-error">error</span>
          <p className="text-sm text-error font-semibold">{error}</p>
        </div>
      ) : activeTab === "QR" ? (
        qrLogs.length === 0 ? (
          <div className="text-center py-20 text-on-surface-variant bg-white border border-outline-variant rounded-2xl">
            <span className="material-symbols-outlined !text-5xl text-outline mb-3 block">history</span>
            <p className="text-sm">ยังไม่มีประวัติการ Generate</p>
          </div>
        ) : (
          <div className="bg-white border border-outline-variant rounded-2xl overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface-container-low border-b border-outline-variant">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-bold text-on-surface-variant uppercase tracking-wider">วันเวลา</th>
                    <th className="px-4 py-3 text-left text-xs font-bold text-on-surface-variant uppercase tracking-wider">ผู้ใช้</th>
                    <th className="px-4 py-3 text-left text-xs font-bold text-on-surface-variant uppercase tracking-wider">DocNum</th>
                    <th className="px-4 py-3 text-left text-xs font-bold text-on-surface-variant uppercase tracking-wider">Running</th>
                    <th className="px-4 py-3 text-right text-xs font-bold text-on-surface-variant uppercase tracking-wider">จำนวน QR</th>
                    <th className="px-4 py-3 text-left text-xs font-bold text-on-surface-variant uppercase tracking-wider">IP</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/50">
                  {qrLogs.map((log) => {
                    const endSeq = log.startSeq + log.quantity - 1;
                    return (
                      <tr key={log.id} className="hover:bg-surface-container-low/50 transition-colors">
                        <td className="px-4 py-3 text-xs text-on-surface-variant whitespace-nowrap">
                          {formatDate(log.generatedAt)}
                        </td>
                        <td className="px-4 py-3">
                          <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-secondary/10 text-secondary rounded-full text-xs font-semibold">
                            <span className="material-symbols-outlined !text-[14px]">person</span>
                            {log.username}
                          </span>
                        </td>
                        <td className="px-4 py-3 font-mono font-semibold text-primary">{log.docNum}</td>
                        <td className="px-4 py-3 font-mono text-xs text-on-surface-variant">
                          {String(log.startSeq).padStart(3, "0")} → {String(endSeq).padStart(3, "0")}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <span className="font-bold text-primary">{log.quantity}</span>
                          <span className="text-on-surface-variant"> ชิ้น</span>
                        </td>
                        <td className="px-4 py-3 text-xs text-outline font-mono">
                          {log.ipAddress || "-"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : activeTab === "AUTH" ? (
        authLogs.length === 0 ? (
          <div className="text-center py-20 text-on-surface-variant bg-white border border-outline-variant rounded-2xl">
            <span className="material-symbols-outlined !text-5xl text-outline mb-3 block">lock_open</span>
            <p className="text-sm">ยังไม่มีประวัติบันทึกการ Logon ในระบบ</p>
          </div>
        ) : (
          <div className="bg-white border border-outline-variant rounded-2xl overflow-hidden shadow-sm">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-surface-container-low border-b border-outline-variant">
                  <tr>
                    <th className="px-4 py-3 text-left text-xs font-bold text-on-surface-variant uppercase tracking-wider">วันเวลา</th>
                    <th className="px-4 py-3 text-left text-xs font-bold text-on-surface-variant uppercase tracking-wider">ผู้ใช้</th>
                    <th className="px-4 py-3 text-left text-xs font-bold text-on-surface-variant uppercase tracking-wider">ช่องทาง (Method)</th>
                    <th className="px-4 py-3 text-left text-xs font-bold text-on-surface-variant uppercase tracking-wider">สถานะ</th>
                    <th className="px-4 py-3 text-left text-xs font-bold text-on-surface-variant uppercase tracking-wider">รายละเอียด / Error</th>
                    <th className="px-4 py-3 text-left text-xs font-bold text-on-surface-variant uppercase tracking-wider">IP Address</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-outline-variant/50">
                  {authLogs.map((log) => {
                    let detailsObj: any = {};
                    try {
                      if (log.details) {
                        detailsObj = JSON.parse(log.details);
                      }
                    } catch {}

                    const loginMethod = detailsObj.loginMethod || "DB";
                    const reason = detailsObj.reason || "-";
                    const isSuccess = log.action === "LOGIN_SUCCESS";

                    return (
                      <tr key={log.id} className="hover:bg-surface-container-low/50 transition-colors">
                        <td className="px-4 py-3 text-xs text-on-surface-variant whitespace-nowrap">
                          {formatDate(log.loggedAt)}
                        </td>
                        <td className="px-4 py-3 font-semibold text-primary">
                          {log.actorUsername}
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <span
                            className={`inline-block px-2.5 py-0.5 rounded font-extrabold text-[10px] uppercase border ${
                              loginMethod === "AD" || loginMethod === "CIAM_SSO"
                                ? "bg-sky-50 text-sky-700 border-sky-200"
                                : "bg-purple-50 text-purple-700 border-purple-200"
                            }`}
                          >
                            {loginMethod}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs">
                          <span
                            className={`inline-flex items-center gap-1 font-bold ${
                              isSuccess ? "text-green-700" : "text-red-700"
                            }`}
                          >
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                isSuccess ? "bg-green-600 animate-pulse" : "bg-red-600"
                              }`}
                            />
                            {isSuccess ? "สำเร็จ" : "ล้มเหลว"}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-xs text-on-surface-variant leading-relaxed max-w-xs truncate" title={reason}>
                          {reason}
                        </td>
                        <td className="px-4 py-3 text-xs text-outline font-mono">
                          {log.ipAddress || "-"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        )
      ) : ciamLogs.length === 0 ? (
        <div className="text-center py-20 text-on-surface-variant bg-white border border-outline-variant rounded-2xl">
          <span className="material-symbols-outlined !text-5xl text-outline mb-3 block">shield_person</span>
          <p className="text-sm">ยังไม่มีประวัติธุรกรรมที่ตรงกับเงื่อนไข</p>
        </div>
      ) : (
        <div className="bg-white border border-outline-variant rounded-2xl overflow-hidden shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-container-low border-b border-outline-variant">
                <tr>
                  <th className="px-3 py-3 text-left text-xs font-bold text-on-surface-variant uppercase tracking-wider">วันเวลา</th>
                  <th className="px-3 py-3 text-left text-xs font-bold text-on-surface-variant uppercase tracking-wider">Event ID</th>
                  <th className="px-3 py-3 text-left text-xs font-bold text-on-surface-variant uppercase tracking-wider">Severity</th>
                  <th className="px-3 py-3 text-left text-xs font-bold text-on-surface-variant uppercase tracking-wider">หมวดหมู่</th>
                  <th className="px-3 py-3 text-left text-xs font-bold text-on-surface-variant uppercase tracking-wider">ข้อความสรุป</th>
                  <th className="px-3 py-3 text-left text-xs font-bold text-on-surface-variant uppercase tracking-wider">CIAM Sync</th>
                  <th className="px-3 py-3 text-left text-xs font-bold text-on-surface-variant uppercase tracking-wider">IP Address</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-outline-variant/50">
                {ciamLogs.map((log) => {
                  const isExpanded = expandedRowId === log.id;
                  return (
                    <Fragment key={log.id}>
                      <tr
                        onClick={() => setExpandedRowId(isExpanded ? null : log.id)}
                        className="hover:bg-surface-container-low/60 transition-colors cursor-pointer"
                      >
                        <td className="px-3 py-3 text-xs text-on-surface-variant whitespace-nowrap">
                          {formatDate(log.createdAt)}
                        </td>
                        <td className="px-3 py-3 text-xs whitespace-nowrap">
                          <span className="inline-block px-2 py-0.5 rounded bg-indigo-50 text-indigo-800 border border-indigo-200 font-mono font-bold">
                            {log.eventId || 5603}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-xs whitespace-nowrap">
                          <span
                            className={`inline-block px-2 py-0.5 rounded border font-bold text-[10px] uppercase ${severityBadgeClass(
                              log.severity,
                            )}`}
                          >
                            {log.severity || "INFO"}
                          </span>
                        </td>
                        <td className="px-3 py-3 text-xs font-mono font-bold text-primary whitespace-nowrap">
                          {log.category}
                        </td>
                        <td className="px-3 py-3 text-xs text-primary max-w-sm truncate" title={log.message}>
                          {log.message}
                        </td>
                        <td className="px-3 py-3 text-xs whitespace-nowrap">
                          {log.shippedToCiam ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200 text-[10px] font-bold">
                              ส่งแล้ว
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 border border-slate-200 text-[10px] font-bold">
                              รอซิงก์
                            </span>
                          )}
                        </td>
                        <td className="px-3 py-3 text-xs font-mono text-outline whitespace-nowrap">
                          {log.ipAddress || "127.0.0.1 (SYSTEM)"}
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="bg-slate-50/90">
                          <td colSpan={7} className="px-4 py-4">
                            <div className="space-y-3 text-xs">
                              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-3">
                                <div>
                                  <span className="text-[10px] font-bold text-outline uppercase block">External Event ID</span>
                                  <span className="font-mono font-semibold text-primary">proregis-tx-{log.id}</span>
                                </div>
                                <div>
                                  <span className="text-[10px] font-bold text-outline uppercase block">Action / Status</span>
                                  <span className="font-mono text-primary">
                                    {log.action} ({log.status})
                                  </span>
                                </div>
                                <div>
                                  <span className="text-[10px] font-bold text-outline uppercase block">Actor → Target</span>
                                  <span className="font-mono text-primary">
                                    {log.actorUsername || log.triggeredBy} → {log.targetUsername || "-"}
                                  </span>
                                </div>
                                <div>
                                  <span className="text-[10px] font-bold text-outline uppercase block">Shipped At</span>
                                  <span className="text-primary">{log.shippedAt ? formatDate(log.shippedAt) : "ยังไม่ส่ง"}</span>
                                </div>
                              </div>
                              <div>
                                <span className="text-[10px] font-bold text-outline uppercase block mb-1">ข้อความเต็ม</span>
                                <p className="p-2.5 bg-white border border-outline-variant/50 rounded-lg text-primary">
                                  {log.message}
                                </p>
                              </div>
                              <div>
                                <span className="text-[10px] font-bold text-outline uppercase block mb-1">Details (Redacted JSON)</span>
                                <pre className="p-3 bg-slate-900 text-slate-100 rounded-xl overflow-x-auto text-[11px] font-mono leading-relaxed">
                                  {formatPrettyJson(log.details)}
                                </pre>
                              </div>
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
