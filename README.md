# KROS MCP

Neoficiálny komunitný MCP (Model Context Protocol) server nad [KROS API](https://developer.kros.sk/) od [RBH Technology](https://www.rbh.sk) (GitHub `@ribohmer`, MIT licencia).

Tento konektor nie je oficiálne prepojený s KROS. Ide o komunitný príspevok od RBH Technology.

## Cieľ projektu

Vytvoriť čistý MCP server pre KROS pod hlavičkou RBH Technology ako komunitný príspevok do Grok Bot / Cursor Marketplace aj pre vlastné použitie (účtovný systém).

## Architektúra a vzor

Projekt nasleduje vzor [websupport-mcp](https://github.com/ribohmer/websupport-mcp).

### Stack

- TypeScript (Node.js)
- Stateless Streamable HTTP (`POST /mcp`, `GET /health`) pre Remote HTTPS pod `rbh.sk` (Google Cloud Run)
- Zachovaná lokálna `stdio` podpora v repozitári

### Bezpečnosť

- Predvolene len read-only nástroje (`readOnlyHint: true`)
- Zápisové nástroje len opt-in (`ALLOW_WRITE=1`)
- Deštruktívne nástroje len opt-in (`ALLOW_DESTRUCTIVE=1` + `confirm: true`)
- Všetky zápisové a deštruktívne testy striktne cez mocky, nikdy proti produkčným účtovným dátam bez výslovného potvrdenia

### Marketplace pripravenosť

- `.cursor-plugin/plugin.json`
- `mcp.json`
- Priehľadné 512×512 PNG logo
- Stručný návod na získanie API prístupu priamo v popise premenných
- Binárne prílohy (PDF faktúry/doklady) ako MCP embedded resource
- Jasné označenie neoficiálneho komunitného konektora od RBH Technology

## Stav

V príprave (návrh a vývoj).
