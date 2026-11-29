"use client";

import { Check, Copy } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";
import { copyDataImageToClipboard } from "@/components/composer-media";
import { Button } from "@/components/ui/button";
import { t } from "@/lib/i18n";

export function artifactRawImageHref(artifactUrl: string): string {
  return `/api/bff/api/artifacts/raw?url=${encodeURIComponent(artifactUrl)}`;
}

export function CopyableImage({
  mediaType,
  base64,
  url,
  alt = "attached",
}: {
  mediaType: string;
  base64: string;
  url?: string;
  alt?: string;
}) {
  const [copied, setCopied] = useState(false);
  const rawHref = url ? artifactRawImageHref(url) : undefined;
  const src = rawHref ?? `data:${mediaType};base64,${base64}`;

  const handleCopy = async () => {
    try {
      await copyDataImageToClipboard(mediaType, base64, rawHref);
      setCopied(true);
      toast.success(t("Image copied"));
      setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error(t("Failed to copy image"));
    }
  };

  return (
    <div className="group/img relative my-1 inline-block max-w-full">
      {/* biome-ignore lint/performance/noImgElement: artifact raw binary or inline data URI */}
      <img
        src={src}
        alt={alt}
        title={url}
        data-artifact-url={url}
        className="max-h-80 rounded-md border border-(--hairline)"
      />
      <Button
        type="button"
        variant="secondary"
        size="icon-sm"
        onClick={() => void handleCopy()}
        title={t("Copy image")}
        aria-label={t("Copy image")}
        className="absolute top-1.5 right-1.5 h-7 w-7 border border-(--hairline) bg-(--panel)/90 opacity-0 shadow-sm backdrop-blur-xs transition-opacity group-hover/img:opacity-100 focus-visible:opacity-100"
      >
        {copied ? <Check className="size-3.5 text-(--ok)" /> : <Copy className="size-3.5" />}
      </Button>
    </div>
  );
}
