# chat

## Stack
- `react-markdown` + `remark-gfm` for rendering assistant replies inside `AgentMsg`
- Browser File APIs for composer uploads
- tRPC query pagination for shared snapshots
- Shared lilka stack otherwise

## External Dependencies
All streaming, upload, and share flows go through the tRPC server.
