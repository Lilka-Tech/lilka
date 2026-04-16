# cowork

## Components
- `CoworkPage.tsx`
- `components/` (organisms)
- `hooks/`

## Shared Components Used
- `@client/lilka/components/*`

## Hooks
- Hooks locais para assinatura de eventos tRPC

## Contexts
TBD

## tRPC Queries/Mutations
- `trpc.tasks.stream`
- `trpc.steps.*`
- `trpc.agencies.*`

## Feature Diagram

```mermaid
graph TD
  CoworkPage --> TaskTimeline
  CoworkPage --> AgencyPanel
  TaskTimeline --> trpc.tasks.stream
  AgencyPanel --> trpc.agencies.list
```
