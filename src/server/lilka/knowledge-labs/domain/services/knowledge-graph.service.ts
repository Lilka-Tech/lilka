import { Injectable } from '@nestjs/common';
import { InjectDataSource } from '@nestjs/typeorm';
import { DataSource } from 'typeorm';
import { runSerializedTransaction } from '@/server/shared/helpers/sqlite-write-coordinator.helper';
import type { UUID } from '@/server/shared/types/uuid';

export interface GraphNode {
  id: string;
  label: string;
  degree: number;
}
export interface GraphEdge {
  source: string;
  target: string;
  weight: number;
}
export interface KnowledgeGraph {
  labId: UUID;
  nodes: GraphNode[];
  edges: GraphEdge[];
}

/** Upper bounds so the graph endpoint and rebuild stay cheap on large labs. */
const MAX_EDGES = 2_000;
const MAX_NODES = 600;

/**
 * Builds and queries the entity co-occurrence graph for a Knowledge Lab. Edges are derived from the
 * `entities` array on the lab's published chunks: any two distinct entities in the same chunk form
 * an undirected edge whose weight is the number of co-occurring chunks. The graph is a materialized
 * projection rebuilt from current chunks, so it is always consistent with source content.
 */
@Injectable()
export class KnowledgeGraphService {
  constructor(@InjectDataSource() private readonly dataSource: DataSource) {}

  /**
   * Rebuilds all co-occurrence edges for a lab from its published chunk entities. Idempotent:
   * replaces the lab's edges wholesale under a serialized write.
   */
  async rebuildForLab(labId: UUID): Promise<{ edges: number }> {
    const rows = (await this.dataSource.query(
      `SELECT c.entities AS entities
       FROM knowledge_chunk_entity c
       JOIN knowledge_source_entity s ON s.id = c.sourceId
       WHERE c.labId = ? AND s.status = 'ready' AND s.publishedVersionId = c.sourceVersionId`,
      [labId],
    )) as Array<{ entities: unknown }>;

    const weights = new Map<string, { source: string; target: string; weight: number }>();
    for (const row of rows) {
      const entities = this.uniqueEntities(row.entities);
      for (let i = 0; i < entities.length; i++) {
        for (let j = i + 1; j < entities.length; j++) {
          const [a, b] = [entities[i], entities[j]].sort((left, right) => left.localeCompare(right));
          if (a === b) continue;
          const key = `${a}\u0000${b}`;
          const existing = weights.get(key);
          if (existing) existing.weight++;
          else weights.set(key, { source: a, target: b, weight: 1 });
        }
      }
    }

    const edges = [...weights.values()].sort((left, right) => right.weight - left.weight).slice(0, MAX_EDGES);

    await runSerializedTransaction(this.dataSource, async (manager) => {
      await manager.query('DELETE FROM knowledge_entity_edge_entity WHERE labId = ?', [labId]);
      for (const edge of edges) {
        await manager.query(
          `INSERT INTO knowledge_entity_edge_entity (id, labId, sourceEntity, targetEntity, weight, createdAt, updatedAt)
           VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
          [crypto.randomUUID(), labId, edge.source, edge.target, edge.weight],
        );
      }
    });

    return { edges: edges.length };
  }

  /** Returns the lab's graph (nodes + edges), bounded for rendering. */
  async getGraph(labId: UUID): Promise<KnowledgeGraph> {
    const edgeRows = (await this.dataSource.query(
      'SELECT sourceEntity, targetEntity, weight FROM knowledge_entity_edge_entity WHERE labId = ? ORDER BY weight DESC LIMIT ?',
      [labId, MAX_EDGES],
    )) as Array<{ sourceEntity: string; targetEntity: string; weight: number }>;

    const degree = new Map<string, number>();
    const edges: GraphEdge[] = [];
    for (const row of edgeRows) {
      edges.push({ source: row.sourceEntity, target: row.targetEntity, weight: Number(row.weight) });
      degree.set(row.sourceEntity, (degree.get(row.sourceEntity) ?? 0) + Number(row.weight));
      degree.set(row.targetEntity, (degree.get(row.targetEntity) ?? 0) + Number(row.weight));
    }

    const nodes: GraphNode[] = [...degree.entries()]
      .sort((left, right) => right[1] - left[1])
      .slice(0, MAX_NODES)
      .map(([label, deg]) => ({ id: label, label, degree: deg }));

    // Drop edges that reference a node trimmed by the MAX_NODES cap to keep the graph consistent.
    const nodeIds = new Set(nodes.map((node) => node.id));
    const boundedEdges = edges.filter((edge) => nodeIds.has(edge.source) && nodeIds.has(edge.target));

    return { labId, nodes, edges: boundedEdges };
  }

  /**
   * Returns entities directly connected to any of the given seed entities, ordered by edge weight.
   * Used by retrieval to expand a query by one graph hop.
   */
  async neighbors(labId: UUID, seeds: string[], limit = 12): Promise<Array<{ entity: string; weight: number }>> {
    if (seeds.length === 0) return [];
    const placeholders = seeds.map(() => '?').join(',');
    const rows = (await this.dataSource.query(
      `SELECT entity, MAX(weight) AS weight FROM (
         SELECT targetEntity AS entity, weight FROM knowledge_entity_edge_entity WHERE labId = ? AND sourceEntity IN (${placeholders})
         UNION ALL
         SELECT sourceEntity AS entity, weight FROM knowledge_entity_edge_entity WHERE labId = ? AND targetEntity IN (${placeholders})
       )
       WHERE entity NOT IN (${placeholders})
       GROUP BY entity ORDER BY weight DESC LIMIT ?`,
      [labId, ...seeds, labId, ...seeds, ...seeds, limit],
    )) as Array<{ entity: string; weight: number }>;
    return rows.map((row) => ({ entity: row.entity, weight: Number(row.weight) }));
  }

  private uniqueEntities(value: unknown): string[] {
    let parsed: unknown = value;
    if (typeof value === 'string') {
      try {
        parsed = JSON.parse(value);
      } catch {
        parsed = [];
      }
    }
    if (!Array.isArray(parsed)) return [];
    const seen = new Set<string>();
    for (const item of parsed) {
      const entity = String(item ?? '').trim();
      if (entity) seen.add(entity);
    }
    return [...seen];
  }
}
