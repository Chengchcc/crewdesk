"use client";

import { useEffect, useState } from "react";
import { artifactRawImageHref } from "@/components/CopyableImage";
import type { ReferenceItem } from "@/components/composer-references";
import { Badge } from "@/components/ui/badge";
import { api } from "@/lib/api";
import { t } from "@/lib/i18n";

interface CachedPreview {
  body?: string;
  metaLines?: string[];
  nodes?: string[];
}

const previewCache = new Map<string, CachedPreview>();

function formatBytes(bytes: number | undefined): string {
  if (bytes === undefined) return "";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function isImageArtifact(item: ReferenceItem): boolean {
  if (item.kind !== "artifact") return false;
  if (item.meta?.mimeType?.startsWith("image/")) return true;
  return /\.(png|jpe?g|gif|webp|svg)$/i.test(item.label);
}

function clipText(raw: string, maxChars = 700, maxLines = 16): string {
  const lines = raw.trim().split("\n");
  const sliced = lines.slice(0, maxLines).join("\n");
  if (sliced.length > maxChars) return `${sliced.slice(0, maxChars)}…`;
  return lines.length > maxLines ? `${sliced}\n…` : sliced;
}

/** Live right-hand preview pane for the Composer `@` resource picker.
 *  Shows real thumbnails for image artifacts and lazy-fetched excerpts for text
 *  artifacts, wiki pages, requirements, and workflows. */
export function ComposerRefPreview({ item }: { item: ReferenceItem | null }) {
  const [loaded, setLoaded] = useState<CachedPreview | null>(null);
  const [loading, setLoading] = useState(false);

  const key = item ? `${item.kind}:${item.value}` : "";
  const isImg = item ? isImageArtifact(item) : false;

  useEffect(() => {
    if (!item || isImg) {
      setLoaded(null);
      setLoading(false);
      return;
    }
    const hit = previewCache.get(key);
    if (hit) {
      setLoaded(hit);
      setLoading(false);
      return;
    }

    const needsFetch =
      (item.kind === "artifact" && item.meta?.encoding !== "base64") ||
      item.kind === "wiki" ||
      item.kind === "workflow" ||
      item.kind === "requirement";

    if (!needsFetch) {
      setLoaded(null);
      setLoading(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setLoaded(null);

    const fetchPreview = async (): Promise<CachedPreview> => {
      if (item.kind === "artifact") {
        const res = await api.downloadArtifact(item.value);
        if (res.encoding === "base64") {
          return { metaLines: [`${res.mimeType} · ${formatBytes(res.size)}`] };
        }
        return {
          body: clipText(res.content),
          metaLines: [`${res.mimeType} · ${formatBytes(res.size)}`],
        };
      }
      if (item.kind === "wiki" && item.meta?.id) {
        const page = await api.getWikiPage(item.meta.id);
        if ("error" in page) return {};
        return {
          body: clipText(page.body ?? ""),
          metaLines: [
            page.frontmatter?.status ? `${page.frontmatter.status}` : "",
            page.frontmatter?.maintainedBy ? `by ${page.frontmatter.maintainedBy}` : "",
          ].filter(Boolean),
        };
      }
      if (item.kind === "requirement" && item.meta?.id) {
        const detail = await api.getRequirement(item.meta.id);
        if (!("requirement" in detail)) return {};
        const req = detail.requirement;
        const parts = [
          req.goal,
          req.expectedDeliverables ? `${t("Deliverables")}: ${req.expectedDeliverables}` : "",
        ].filter(Boolean);
        return {
          body: clipText(parts.join("\n\n")),
          metaLines: [detail.derivedStatus ?? req.status].filter(Boolean),
        };
      }
      if (item.kind === "workflow" && item.meta?.id) {
        const wf = await api.getWorkflowDefinition(item.meta.id);
        const def = wf.definition;
        const nodes = Array.isArray(def?.nodes)
          ? def.nodes.map((n: { id: string; type?: string }) =>
              n.type ? `${n.id} (${n.type})` : n.id,
            )
          : [];
        return {
          body: def?.description ? clipText(def.description) : undefined,
          nodes: nodes.slice(0, 8),
        };
      }
      return {};
    };

    void fetchPreview()
      .then((res) => {
        previewCache.set(key, res);
        if (!cancelled) setLoaded(res);
      })
      .catch(() => {
        if (!cancelled) setLoaded(null);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [item, key, isImg]);

  if (!item) {
    return (
      <div className="hidden w-72 shrink-0 flex-col justify-center border-l border-(--hairline) bg-(--canvas-soft)/40 p-3 text-center text-[11px] text-(--faint) sm:flex">
        {t("Hover or select an item to preview")}
      </div>
    );
  }

  return (
    <div
      data-testid="composer-ref-preview"
      className="hidden w-72 shrink-0 flex-col gap-2 overflow-y-auto border-l border-(--hairline) bg-(--canvas-soft)/40 p-3 sm:flex"
    >
      <div className="space-y-0.5">
        <div className="truncate text-xs font-medium text-(--ink-strong)">{item.label}</div>
        <div className="break-all font-mono text-[10px] text-(--mute)">{item.value}</div>
      </div>

      {/* Metadata pills */}
      <div className="flex flex-wrap gap-1">
        {item.meta?.status && (
          <Badge variant="secondary" className="text-[10px]">
            {item.meta.status}
          </Badge>
        )}
        {item.meta?.role && (
          <Badge variant="secondary" className="text-[10px]">
            {item.meta.role}
          </Badge>
        )}
        {item.meta?.model && (
          <Badge variant="outline" className="font-mono text-[10px]">
            {item.meta.model}
          </Badge>
        )}
        {item.meta?.size !== undefined && (
          <Badge variant="outline" className="font-mono text-[10px]">
            {formatBytes(item.meta.size)}
          </Badge>
        )}
        {item.meta?.defaultBranch && (
          <Badge variant="outline" className="font-mono text-[10px]">
            {item.meta.defaultBranch}
          </Badge>
        )}
        {loaded?.metaLines?.map((line) => (
          <Badge key={line} variant="outline" className="font-mono text-[10px]">
            {line}
          </Badge>
        ))}
      </div>

      {/* Image thumbnail preview */}
      {isImg && (
        <div className="overflow-hidden rounded-md border border-(--hairline) bg-black/20 p-1">
          {/* biome-ignore lint/performance/noImgElement: artifact raw binary preview */}
          <img
            src={artifactRawImageHref(item.value)}
            alt={item.label}
            className="max-h-40 w-full rounded object-contain"
          />
        </div>
      )}

      {/* Workflow nodes preview */}
      {loaded?.nodes && loaded.nodes.length > 0 && (
        <div className="flex flex-wrap gap-1">
          {loaded.nodes.map((node) => (
            <span
              key={node}
              className="rounded border border-(--hairline) bg-(--panel) px-1.5 py-0.5 font-mono text-[10px] text-(--mute)"
            >
              {node}
            </span>
          ))}
        </div>
      )}

      {/* Project repo URL */}
      {item.meta?.repoUrl && (
        <div className="break-all rounded border border-(--hairline) bg-(--panel)/70 px-2 py-1 font-mono text-[10px] text-(--body)">
          {item.meta.repoUrl}
        </div>
      )}

      {/* Text / excerpt preview */}
      {loading ? (
        <p className="text-[11px] text-(--faint)">{t("Loading preview…")}</p>
      ) : loaded?.body ? (
        <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-(--hairline) bg-(--panel)/75 p-2 font-mono text-[10px] leading-relaxed text-(--body)">
          {loaded.body}
        </pre>
      ) : item.meta?.summary ? (
        <p className="max-h-40 overflow-y-auto whitespace-pre-wrap break-words rounded-md border border-(--hairline) bg-(--panel)/75 p-2 text-[11px] leading-relaxed text-(--body)">
          {clipText(item.meta.summary, 400, 10)}
        </p>
      ) : null}
    </div>
  );
}
