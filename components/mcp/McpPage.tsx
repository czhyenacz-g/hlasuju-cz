import { MCP_LIMITS, absolute, endpointUrl, toolDocs, type McpConfig, type McpTool } from "@/lib/mcp/core";
import { clientStrings, mcpStrings } from "@/lib/mcp/strings";
import { CopyButton, GuideDetails, TryTool, type TryField } from "./McpInteractive";

/** Třídy podle vzhledu projektu. Rozložení je společné, barvy a písmo dodá web. */
export type McpUi = { wrap: string; h1: string; lead: string; h2: string; h3: string; text: string; muted: string; card: string; code: string; button: string; link: string; input: string };

const GUIDES = {
  claude: "https://support.claude.com/en/articles/11175166",
  chatgpt: "https://help.openai.com/en/articles/12584461",
  claudeCode: "https://code.claude.com/docs/en/mcp",
  cursor: "https://cursor.com/docs/context/mcp",
  other: "https://modelcontextprotocol.io/clients",
};

export function McpPage({ config, tools, ui, heading = true }: { config: McpConfig; tools: McpTool[]; ui: McpUi; heading?: boolean }) {
  const t = mcpStrings[config.lang];
  const ct = clientStrings(config.lang);
  const endpoint = endpointUrl(config);
  const snippet: Partial<Record<keyof typeof GUIDES, string>> = {
    claudeCode: `claude mcp add --transport http ${config.id} ${endpoint}`,
    cursor: JSON.stringify({ mcpServers: { [config.id]: { url: endpoint } } }, null, 2),
  };
  const pre = `mt-3 overflow-x-auto whitespace-pre-wrap break-all text-sm ${ui.code}`;
  const rows: [string, string][] = [
    [t.rows.transport, "Streamable HTTP"],
    [t.rows.protocol, t.rows.protocolValue],
    [t.rows.auth, t.rows.authValue],
    [t.rows.limits, t.rows.limitsValue(MCP_LIMITS.requestsPerMinute)],
    [t.rows.errors, t.rows.errorsValue],
    [t.rows.version, config.version],
  ];
  const legal = [
    [t.privacyLink, config.privacyUrl],
    [t.termsLink, config.termsUrl],
    [t.contactLink, config.contactUrl],
  ].filter((x): x is [string, string] => Boolean(x[1]));

  return (
    <div className={ui.wrap}>
      {heading && <h1 className={ui.h1}>{t.title(config.name)}</h1>}
      <p className={ui.lead}>{config.lead}</p>
      <p className={`mt-4 text-sm ${ui.muted}`}>{t.facts.join(" · ")}</p>

      <h2 className={ui.h2}>{t.endpoint}</h2>
      <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <code className={`min-w-0 flex-1 break-all text-sm ${ui.code}`}>{endpoint}</code>
        <CopyButton value={endpoint} event="mcp_endpoint_copy" className={`shrink-0 ${ui.button}`} t={ct} />
      </div>

      <h2 className={ui.h2}>{t.examples}</h2>
      <ul className="mt-4 space-y-3">
        {config.examples.map((example) => (
          <li key={example} className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
            <span className={ui.text}>{example}</span>
            <CopyButton value={example} event="mcp_example_click" className={`shrink-0 self-start text-sm sm:self-center ${ui.link}`} t={ct} />
          </li>
        ))}
      </ul>

      <h2 className={ui.h2}>{t.tools}</h2>
      <div className="mt-4 space-y-4">
        {toolDocs(config, tools).map((tool) => {
          const properties = Object.entries(tool.input_schema.properties ?? {});
          const example = tool.example_arguments as Record<string, unknown>;
          const fields: TryField[] = properties.map(([name, p]) => ({ name, type: p.type, options: p.type === "boolean" ? ["true", "false"] : p.enum, value: typeof example[name] === "object" ? JSON.stringify(example[name], null, 2) : String(example[name] ?? "") }));
          return (
            <section key={tool.name} className={ui.card}>
              <h3 className={ui.h3}>{tool.title}</h3>
              <p className={`mt-1 break-all font-mono text-xs ${ui.muted}`}>{tool.name}</p>
              <p className={`mt-2 ${ui.text}`}>{tool.about}</p>
              {properties.length === 0 ? (
                <p className={`mt-2 text-sm ${ui.muted}`}>{t.noParams}</p>
              ) : (
                <ul className={`mt-2 space-y-1 text-sm ${ui.muted}`}>
                  {properties.map(([name, p]) => (
                    <li key={name}>
                      <span className="font-mono">{name}</span> ({tool.input_schema.required?.includes(name) ? t.required : t.optional}){p.description ? `: ${p.description}` : ""}
                    </li>
                  ))}
                </ul>
              )}
              <TryTool tool={tool.name} fields={fields} ui={ui} t={ct} />
            </section>
          );
        })}
      </div>

      <h2 className={ui.h2}>{t.connect}</h2>
      <div className="mt-4 space-y-3">
        {(Object.keys(GUIDES) as (keyof typeof GUIDES)[]).map((key) => (
          <GuideDetails key={key} client={key} summary={t.clients[key][0]} className={ui.card} summaryClassName={`cursor-pointer ${ui.h3}`}>
            <p className={`mt-3 ${ui.text}`}>{t.clients[key][1]}</p>
            {snippet[key] && <pre className={pre}>{snippet[key]}</pre>}
            <p className="mt-3 text-sm"><a href={GUIDES[key]} rel="noopener" className={ui.link}>{t.officialGuide}</a></p>
          </GuideDetails>
        ))}
        <details className={ui.card}>
          <summary className={`cursor-pointer ${ui.h3}`}>{t.technical}</summary>
          <dl className="mt-3 space-y-2 text-sm">
            {rows.map(([key, value]) => (
              <div key={key} className="sm:flex sm:gap-4">
                <dt className={`sm:w-32 sm:shrink-0 ${ui.muted}`}>{key}</dt>
                <dd className={ui.text}>{value}</dd>
              </div>
            ))}
          </dl>
        </details>
      </div>

      <h2 className={ui.h2}>{t.data}</h2>
      <p className={`mt-4 ${ui.text}`}>{config.dataNote}</p>

      <h2 className={ui.h2}>{t.privacy}</h2>
      <p className={`mt-4 ${ui.text}`}>{t.privacyText}</p>
      {legal.length > 0 && (
        <p className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {legal.map(([label, url]) => <a key={label} href={url.startsWith("mailto:") ? url : absolute(config, url)} className={ui.link}>{label}</a>)}
        </p>
      )}

      <h2 className={ui.h2}>{t.machine}</h2>
      <p className="mt-4 flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <a href="/llms.txt" className={ui.link}>llms.txt</a>
        <a href="/mcp.json" className={ui.link}>mcp.json</a>
      </p>
    </div>
  );
}
