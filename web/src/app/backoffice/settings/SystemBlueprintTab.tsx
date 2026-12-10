"use client";

import React, { useState, useEffect, useMemo, useRef } from "react";
import { getApiBaseUrl } from "@/lib/api";

interface BlueprintSection {
  id: string;
  filename: string;
  title: string;
  content: string;
  line_count: number;
  has_mermaid: boolean;
  updated_at: string;
}

interface BlueprintResponse {
  application: string;
  framework_version: string;
  last_updated_at: string | null;
  total_sections: number;
  sections: BlueprintSection[];
}

function MermaidDiagram({ code, id }: { code: string; id: string }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [svg, setSvg] = useState<string>("");
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    const renderDiagram = async () => {
      try {
        const mermaidMod = await import("mermaid");
        const mermaid = mermaidMod.default;
        mermaid.initialize({
          startOnLoad: false,
          theme: "neutral",
          securityLevel: "strict",
        });
        const renderId = `bp_mmd_${id.replace(/[^a-zA-Z0-9_]/g, "_")}_${Math.floor(Math.random() * 100000)}`;
        const result = await mermaid.render(renderId, code);
        if (active) {
          setSvg(result.svg);
          setFailed(false);
        }
      } catch {
        if (active) {
          setFailed(true);
        }
      }
    };
    renderDiagram();
    return () => {
      active = false;
    };
  }, [code, id]);

  if (failed || !svg) {
    return (
      <pre className="p-3 bg-slate-900 text-slate-100 rounded-xl text-[11px] overflow-x-auto font-mono">
        {code}
      </pre>
    );
  }

  return (
    <div
      ref={containerRef}
      className="p-4 bg-white border border-outline-variant/40 rounded-xl overflow-x-auto my-3"
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

function renderInlineMarkdown(text: string): React.ReactNode {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, idx) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length >= 2) {
      return (
        <code
          key={idx}
          className="px-1.5 py-0.5 rounded bg-slate-100 text-slate-800 font-mono text-[11px]"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length >= 4) {
      return <strong key={idx}>{part.slice(2, -2)}</strong>;
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

function MarkdownRenderer({ content, sectionId }: { content: string; sectionId: string }) {
  const blocks = useMemo(() => {
    const lines = content.split(/\r?\n/);
    const out: Array<
      | { type: "heading"; level: number; text: string }
      | { type: "code"; lang: string; code: string }
      | { type: "table"; rows: string[][] }
      | { type: "quote"; lines: string[] }
      | { type: "list"; items: string[] }
      | { type: "hr" }
      | { type: "paragraph"; text: string }
    > = [];

    let i = 0;
    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) {
        i++;
        continue;
      }

      if (trimmed.startsWith("```")) {
        const lang = trimmed.slice(3).trim().toLowerCase();
        const codeLines: string[] = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith("```")) {
          codeLines.push(lines[i]);
          i++;
        }
        i++; // skip closing fence
        out.push({ type: "code", lang, code: codeLines.join("\n") });
        continue;
      }

      if (trimmed === "---" || trimmed === "***") {
        out.push({ type: "hr" });
        i++;
        continue;
      }

      const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
      if (headingMatch) {
        out.push({
          type: "heading",
          level: headingMatch[1].length,
          text: headingMatch[2],
        });
        i++;
        continue;
      }

      if (trimmed.startsWith(">")) {
        const qLines: string[] = [];
        while (i < lines.length && lines[i].trim().startsWith(">")) {
          qLines.push(lines[i].trim().replace(/^>\s?/, ""));
          i++;
        }
        out.push({ type: "quote", lines: qLines });
        continue;
      }

      if (trimmed.startsWith("|")) {
        const rows: string[][] = [];
        while (i < lines.length && lines[i].trim().startsWith("|")) {
          const rowRaw = lines[i].trim();
          const cells = rowRaw
            .replace(/^\|/, "")
            .replace(/\|$/, "")
            .split("|")
            .map((c) => c.trim());
          // Skip markdown alignment separator line like | :--- | :---: |
          const isSep = cells.every((c) => /^:?-{2,}:?$/.test(c));
          if (!isSep) {
            rows.push(cells);
          }
          i++;
        }
        if (rows.length > 0) {
          out.push({ type: "table", rows });
        }
        continue;
      }

      if (/^([-*]|\d+\.|-\s\[[ xX]\])\s+/.test(trimmed)) {
        const items: string[] = [];
        while (i < lines.length && /^([-*]|\d+\.|-\s\[[ xX]\])\s+/.test(lines[i].trim())) {
          items.push(lines[i].trim().replace(/^([-*]|\d+\.)\s+/, ""));
          i++;
        }
        out.push({ type: "list", items });
        continue;
      }

      const paraLines: string[] = [];
      while (
        i < lines.length &&
        lines[i].trim() !== "" &&
        !lines[i].trim().startsWith("#") &&
        !lines[i].trim().startsWith("```") &&
        !lines[i].trim().startsWith("|") &&
        !lines[i].trim().startsWith(">") &&
        lines[i].trim() !== "---"
      ) {
        paraLines.push(lines[i].trim());
        i++;
      }
      if (paraLines.length > 0) {
        out.push({ type: "paragraph", text: paraLines.join(" ") });
      }
    }

    return out;
  }, [content]);

  return (
    <div className="space-y-3 text-xs text-slate-700 leading-relaxed">
      {blocks.map((b, idx) => {
        if (b.type === "hr") {
          return <hr key={idx} className="border-outline-variant/40 my-3" />;
        }
        if (b.type === "heading") {
          if (b.level === 1) {
            return (
              <h2 key={idx} className="text-lg font-black text-primary pt-1">
                {renderInlineMarkdown(b.text)}
              </h2>
            );
          }
          if (b.level === 2) {
            return (
              <h3 key={idx} className="text-sm font-black text-primary border-b border-outline-variant/30 pb-1.5 pt-2">
                {renderInlineMarkdown(b.text)}
              </h3>
            );
          }
          return (
            <h4 key={idx} className="text-xs font-bold text-secondary pt-1">
              {renderInlineMarkdown(b.text)}
            </h4>
          );
        }
        if (b.type === "quote") {
          return (
            <div key={idx} className="p-3 bg-sky-50 border-l-4 border-sky-500 rounded-r-xl text-[11px] text-sky-950 space-y-1">
              {b.lines.map((l, qIdx) => (
                <p key={qIdx}>{renderInlineMarkdown(l)}</p>
              ))}
            </div>
          );
        }
        if (b.type === "code") {
          if (b.lang === "mermaid") {
            return <MermaidDiagram key={idx} code={b.code} id={`${sectionId}_${idx}`} />;
          }
          return (
            <pre key={idx} className="p-3 bg-slate-900 text-slate-100 rounded-xl text-[11px] overflow-x-auto font-mono">
              {b.code}
            </pre>
          );
        }
        if (b.type === "table") {
          const [header, ...body] = b.rows;
          return (
            <div key={idx} className="overflow-x-auto border border-outline-variant/40 rounded-xl">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead className="bg-slate-100 text-primary font-bold">
                  <tr>
                    {header.map((cell, cIdx) => (
                      <th key={cIdx} className="px-3 py-2 border-b border-outline-variant/40">
                        {renderInlineMarkdown(cell)}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {body.map((row, rIdx) => (
                    <tr key={rIdx} className="odd:bg-white even:bg-slate-50/50">
                      {row.map((cell, cIdx) => (
                        <td key={cIdx} className="px-3 py-2 border-b border-outline-variant/20 align-top">
                          {renderInlineMarkdown(cell)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          );
        }
        if (b.type === "list") {
          return (
            <ul key={idx} className="list-disc pl-5 space-y-1">
              {b.items.map((item, lIdx) => (
                <li key={lIdx}>{renderInlineMarkdown(item)}</li>
              ))}
            </ul>
          );
        }
        return <p key={idx}>{renderInlineMarkdown(b.text)}</p>;
      })}
    </div>
  );
}

export default function SystemBlueprintTab() {
  const [data, setData] = useState<BlueprintResponse | null>(null);
  const [selectedId, setSelectedId] = useState<string>("");
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [exporting, setExporting] = useState(false);

  useEffect(() => {
    const load = async () => {
      setLoading(true);
      setError("");
      try {
        const token = sessionStorage.getItem("bo_token") || "";
        const res = await fetch(`${getApiBaseUrl()}/v1/system/blueprint`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) {
          const err = await res.json().catch(() => ({}));
          throw new Error(err.message || `ไม่สามารถโหลด System Blueprint ได้ (HTTP ${res.status})`);
        }
        const json: BlueprintResponse = await res.json();
        setData(json);
        if (json.sections.length > 0) {
          setSelectedId(json.sections[0].id);
        }
      } catch (err: any) {
        setError(err.message || "เกิดข้อผิดพลาดในการโหลด System Blueprint");
      } finally {
        setLoading(false);
      }
    };
    load();
  }, []);

  const filteredSections = useMemo(() => {
    if (!data) return [];
    const q = searchQuery.trim().toLowerCase();
    if (!q) return data.sections;
    return data.sections.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.filename.toLowerCase().includes(q) ||
        s.content.toLowerCase().includes(q),
    );
  }, [data, searchQuery]);

  const activeSection = useMemo(() => {
    if (filteredSections.length === 0) return null;
    return filteredSections.find((s) => s.id === selectedId) || filteredSections[0];
  }, [filteredSections, selectedId]);

  const handleExportMd = async () => {
    setExporting(true);
    try {
      const token = sessionStorage.getItem("bo_token") || "";
      const res = await fetch(`${getApiBaseUrl()}/v1/system/blueprint/export`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!res.ok) {
        throw new Error("Export failed");
      }
      const blob = await res.blob();
      const disp = res.headers.get("Content-Disposition") || "";
      const match = disp.match(/filename="?([^"]+)"?/i);
      const filename = match?.[1] || "PROREGIS_SYSTEM_BLUEPRINT.md";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch {
      setError("ไม่สามารถ Export ไฟล์ Markdown ได้");
    } finally {
      setExporting(false);
    }
  };

  if (loading) {
    return (
      <div className="bg-white rounded-2xl border border-outline-variant/30 shadow-sm p-8 flex flex-col items-center justify-center gap-3">
        <div className="w-8 h-8 border-4 border-secondary border-t-transparent rounded-full animate-spin" />
        <span className="text-xs font-semibold text-outline">กำลังโหลดเอกสาร System Blueprint...</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="bg-white rounded-2xl border border-error/30 shadow-sm p-6 text-center space-y-2">
        <span className="material-symbols-outlined text-error !text-[36px]">description</span>
        <p className="text-xs font-bold text-error">{error}</p>
      </div>
    );
  }

  return (
    <div className="bg-white rounded-2xl border border-outline-variant/30 shadow-sm p-6 space-y-5 animate-fade-in">
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 border-b border-outline-variant/40 pb-4">
        <div>
          <h2 className="font-bold text-base text-primary flex items-center gap-2">
            <span className="material-symbols-outlined text-secondary">architecture</span>
            System Blueprint (Admin — Docs-as-Code v{data?.framework_version || "2.17.0"})
          </h2>
          <p className="text-[11px] text-outline mt-0.5">
            เอกสารพิมพ์เขียวระบบจาก <code className="bg-slate-100 px-1 rounded">docs/blueprint/*.md</code> (Zero-Secrets • ISO 27001 Ready)
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          <button
            type="button"
            onClick={handleExportMd}
            disabled={exporting}
            className="h-10 px-4 bg-secondary hover:opacity-95 text-white text-xs font-bold rounded-xl shadow-xs flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
          >
            <span className="material-symbols-outlined !text-[16px]">download</span>
            <span>{exporting ? "กำลัง Export..." : "Export .md"}</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="h-10 px-4 border border-outline-variant text-primary hover:bg-slate-100 text-xs font-bold rounded-xl flex items-center gap-1.5 cursor-pointer"
          >
            <span className="material-symbols-outlined !text-[16px]">print</span>
            <span>พิมพ์ / Save PDF</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-5">
        {/* Left TOC + Search */}
        <div className="lg:col-span-1 space-y-3 print:hidden">
          <div className="relative">
            <span className="absolute left-3 top-1/2 -translate-y-1/2 material-symbols-outlined text-outline !text-[18px]">
              search
            </span>
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="ค้นหาใน Blueprint..."
              className="w-full h-10 pl-9 pr-3 bg-surface-container-low border border-outline-variant/60 rounded-xl text-xs outline-none focus:border-secondary"
            />
          </div>

          <div className="space-y-1.5">
            {filteredSections.map((sec) => {
              const isSelected = activeSection?.id === sec.id;
              return (
                <button
                  key={sec.id}
                  type="button"
                  onClick={() => setSelectedId(sec.id)}
                  className={`w-full text-left p-3 rounded-xl border transition cursor-pointer ${
                    isSelected
                      ? "bg-secondary/10 border-secondary text-primary"
                      : "bg-surface-container-lowest border-outline-variant/40 text-on-surface-variant hover:bg-slate-50"
                  }`}
                >
                  <div className="text-xs font-bold line-clamp-2">{sec.title}</div>
                  <div className="flex items-center justify-between gap-2 mt-1.5 text-[10px] text-outline">
                    <span>{sec.line_count} บรรทัด</span>
                    {sec.has_mermaid && (
                      <span className="px-1.5 py-0.5 rounded bg-sky-100 text-sky-800 font-bold">
                        Mermaid
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
            {filteredSections.length === 0 && (
              <div className="text-xs text-outline text-center py-4">ไม่พบหัวข้อที่ตรงกับคำค้นหา</div>
            )}
          </div>
        </div>

        {/* Right Document Viewer */}
        <div className="lg:col-span-3 bg-surface-container-lowest border border-outline-variant/40 rounded-2xl p-5 min-h-[420px]">
          {activeSection ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-outline-variant/30 text-[11px] text-outline">
                <span className="font-mono font-semibold">{activeSection.filename}</span>
                <span>
                  อัปเดตล่าสุด: {new Date(activeSection.updated_at).toLocaleString("th-TH")}
                </span>
              </div>
              <MarkdownRenderer content={activeSection.content} sectionId={activeSection.id} />
            </div>
          ) : (
            <div className="text-xs text-outline text-center py-12">เลือกหมวดเอกสารจากแถบด้านซ้าย</div>
          )}
        </div>
      </div>
    </div>
  );
}
