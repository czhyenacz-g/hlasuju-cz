
## MCP server pro AI asistenty

Web má veřejný MCP server jen pro čtení: `/api/mcp`, dokumentace `/mcp`, dále `/llms.txt` a `/mcp.json`.

- `lib/mcp/config.ts` je jediný zdroj textů a metadat, `lib/mcp/tools.ts` nástroje projektu. `lib/mcp/core.ts` je společný všem projektům (vzor je v repozitáři `starter`), projektové věci do něj nepiš.
- Při nové veřejné funkci zvaž, jestli má smysl zpřístupnit ji nástrojem. Použij existující logiku a data, kvůli MCP nestav nic složitého a nezveřejňuj neveřejná data.
- Po změně uprav texty, zvyš `version`, spusť `node scripts/mcp-server-json.ts` a testy. `registryName` neměň.
