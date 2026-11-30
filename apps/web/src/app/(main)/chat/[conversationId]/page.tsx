import { parseEnv } from "@chengchenccc/config";
import { ConversationCanvas } from "@/components/ConversationCanvas";
import { createServerClient, unwrap } from "@/lib/client";
import { decodeRouteParam } from "@/lib/route-param";

export default async function ConversationPage({
  params,
  searchParams,
}: {
  params: Promise<{ conversationId: string }>;
  searchParams: Promise<{ initial?: string; at?: string; replay?: string }>;
}) {
  const { conversationId: rawId } = await params;
  const id = decodeRouteParam(rawId);
  const { initial, at, replay } = await searchParams;
  const env = parseEnv(process.env);
  const client = createServerClient(env.BACKEND_URL, env.BACKEND_AUTH_TOKEN);
  const snapshot = await unwrap(client.api.conversations({ id }).get()).catch(() => null);
  return (
    <ConversationCanvas
      conversationId={id}
      snapshot={snapshot}
      initialMessage={initial}
      anchorSeq={at ? Number(at) : null}
      initialReplay={replay === "1"}
    />
  );
}
