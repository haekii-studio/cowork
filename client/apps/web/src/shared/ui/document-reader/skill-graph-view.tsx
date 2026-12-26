import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Badge, Button } from "@haekii-studio/ui-react";
import { Icon } from "@/shared/ui/icon";
import type { SkillGraphModel, SkillGraphNode } from "./skill-graph";

interface SkillGraphViewProps {
  readonly graph: SkillGraphModel;
  readonly selectedNodeId: string;
  readonly onSelectNode: (nodeId: string) => void;
  readonly onOpenFileInReader: (filePath: string) => void;
}

function buildCubicEdgePath(source: SkillGraphNode, target: SkillGraphNode): string {
  const sameOrRight = target.x >= source.x;
  const sx = sameOrRight ? source.x + source.width : source.x;
  const sy = source.y + source.height / 2;
  const tx = sameOrRight ? target.x : target.x + target.width;
  const ty = target.y + target.height / 2;
  const dx = Math.max(42, Math.abs(tx - sx) * 0.52);
  const c1x = sameOrRight ? sx + dx : sx - dx;
  const c2x = sameOrRight ? tx - dx : tx + dx;
  return `M ${sx} ${sy} C ${c1x} ${sy}, ${c2x} ${ty}, ${tx} ${ty}`;
}

/**
 * 에이전트 스킬의 SKILL.md · 참조 지침 · 스크립트 · 온톨로지 연관성을
 * 도트 그리드 노드-엣지 캔버스로 시각화하고 파일 선택을 돕는 뷰입니다.
 */
export function SkillGraphView({
  graph,
  selectedNodeId,
  onSelectNode,
  onOpenFileInReader,
}: SkillGraphViewProps) {
  const [zoom, setZoom] = useState(100);

  const nodeMap = useMemo(
    () => new Map(graph.nodes.map((node) => [node.id, node])),
    [graph.nodes],
  );

  const activeNode = nodeMap.get(selectedNodeId) ?? graph.nodes[0] ?? null;

  const { connectedEdgeIds, outgoing, incoming } = useMemo(() => {
    const edgeSet = new Set<string>();
    const outList: Array<{ node: SkillGraphNode; label: string }> = [];
    const inList: Array<{ node: SkillGraphNode; label: string }> = [];

    if (!activeNode) {
      return { connectedEdgeIds: edgeSet, outgoing: outList, incoming: inList };
    }

    for (const edge of graph.edges) {
      if (edge.from === activeNode.id) {
        edgeSet.add(edge.id);
        const target = nodeMap.get(edge.to);
        if (target) outList.push({ node: target, label: edge.label });
      } else if (edge.to === activeNode.id) {
        edgeSet.add(edge.id);
        const source = nodeMap.get(edge.from);
        if (source) inList.push({ node: source, label: edge.label });
      }
    }

    return { connectedEdgeIds: edgeSet, outgoing: outList, incoming: inList };
  }, [activeNode, graph.edges, nodeMap]);

  const adjustZoom = (delta: number) => {
    setZoom((prev) => Math.max(70, Math.min(130, prev + delta)));
  };

  return (
    <div className="cowork-graph-shell">
      <div className="cowork-graph-canvas-wrap">
        <div className="cowork-graph-scroll">
          <div
            className="cowork-graph-stage"
            style={{
              width: `${graph.width}px`,
              height: `${graph.height}px`,
              transform: `scale(${zoom / 100})`,
            }}
          >
            <svg
              className="cowork-graph-edges"
              viewBox={`0 0 ${graph.width} ${graph.height}`}
              width={graph.width}
              height={graph.height}
              aria-hidden="true"
            >
              {graph.edges.map((edge) => {
                const source = nodeMap.get(edge.from);
                const target = nodeMap.get(edge.to);
                if (!source || !target) return null;
                const d = buildCubicEdgePath(source, target);
                const isHot = connectedEdgeIds.has(edge.id);
                const sx = target.x >= source.x ? source.x + source.width : source.x;
                const sy = source.y + source.height / 2;
                const tx = target.x >= source.x ? target.x : target.x + target.width;
                const ty = target.y + target.height / 2;

                return (
                  <g key={edge.id}>
                    <path
                      d={d}
                      className="cowork-graph-edge"
                      data-hot={isHot ? "" : undefined}
                      data-explicit={edge.explicit ? "" : undefined}
                    />
                    <circle
                      cx={sx}
                      cy={sy}
                      r={3.2}
                      className="cowork-graph-port"
                      data-hot={isHot ? "" : undefined}
                    />
                    <circle
                      cx={tx}
                      cy={ty}
                      r={3.2}
                      className="cowork-graph-port"
                      data-hot={isHot ? "" : undefined}
                    />
                  </g>
                );
              })}
            </svg>

            {graph.nodes.map((node) => {
              const isSelected = activeNode?.id === node.id;
              return (
                <button
                  key={node.id}
                  type="button"
                  className="cowork-graph-node"
                  data-kind={node.kind}
                  data-selected={isSelected ? "" : undefined}
                  style={{
                    left: `${node.x}px`,
                    top: `${node.y}px`,
                    width: `${node.width}px`,
                    minHeight: `${node.height}px`,
                  }}
                  onClick={() => onSelectNode(node.id)}
                  onDoubleClick={() => {
                    if (node.filePath) onOpenFileInReader(node.filePath);
                  }}
                >
                  <div className="cowork-graph-node-head">
                    <span className="cowork-graph-node-pill" data-kind={node.kind}>
                      {node.roleLabel}
                    </span>
                    <span className="cowork-graph-node-meta">{node.meta}</span>
                  </div>
                  <div className="cowork-graph-node-title cowork-mono" title={node.id}>
                    {node.label}
                  </div>
                  <p className="cowork-graph-node-summary">{node.summary}</p>
                </button>
              );
            })}
          </div>
        </div>

        <div className="cowork-graph-zoom" role="toolbar" aria-label="관계 맵 확대 축소">
          <button
            type="button"
            className="cowork-graph-zoom-btn"
            aria-label="축소"
            onClick={() => adjustZoom(-10)}
          >
            −
          </button>
          <button
            type="button"
            className="cowork-graph-zoom-val"
            title="100%로 초기화"
            onClick={() => setZoom(100)}
          >
            {zoom}%
          </button>
          <button
            type="button"
            className="cowork-graph-zoom-btn"
            aria-label="확대"
            onClick={() => adjustZoom(10)}
          >
            +
          </button>
        </div>
      </div>

      {/* 우측 선택 노드 인스펙터 */}
      <aside className="cowork-graph-inspector" aria-label="선택한 지침 노드 정보">
        {activeNode ? (
          <>
            <div className="cowork-graph-insp-top">
              <div className="cowork-row" style={{ gap: "6px", flexWrap: "wrap" }}>
                <Badge
                  color={
                    activeNode.kind === "entry"
                      ? "brand"
                      : activeNode.kind === "ontology"
                        ? "success"
                        : "neutral"
                  }
                  variant="filled"
                  size="xs"
                >
                  {activeNode.roleLabel}
                </Badge>
                <span className="cowork-muted" style={{ fontSize: "var(--hkui-sys-font-size-2xs)" }}>
                  {activeNode.meta}
                </span>
              </div>

              <h3 className="cowork-graph-insp-title cowork-mono">{activeNode.label}</h3>
              <p className="cowork-graph-insp-path cowork-mono">{activeNode.subPath}</p>
              <p className="cowork-graph-insp-desc">{activeNode.summary}</p>

              {outgoing.length > 0 ? (
                <div className="cowork-reader-insp-section">
                  <div className="cowork-reader-rail-head">
                    <span>참조하는 대상 ({outgoing.length})</span>
                  </div>
                  <div className="cowork-reader-rel-list">
                    {outgoing.map((item) => (
                      <button
                        key={item.node.id}
                        type="button"
                        className="cowork-reader-rel-item"
                        onClick={() => onSelectNode(item.node.id)}
                      >
                        <span className="cowork-reader-rel-name cowork-mono">{item.node.label}</span>
                        <span className="cowork-reader-rel-hint">{item.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {incoming.length > 0 ? (
                <div className="cowork-reader-insp-section">
                  <div className="cowork-reader-rail-head">
                    <span>이 문서를 참조함 ({incoming.length})</span>
                  </div>
                  <div className="cowork-reader-rel-list">
                    {incoming.map((item) => (
                      <button
                        key={item.node.id}
                        type="button"
                        className="cowork-reader-rel-item"
                        onClick={() => onSelectNode(item.node.id)}
                      >
                        <span className="cowork-reader-rel-name cowork-mono">{item.node.label}</span>
                        <span className="cowork-reader-rel-hint">{item.label}</span>
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}
            </div>

            <div className="cowork-graph-insp-footer">
              {activeNode.filePath ? (
                <Button
                  type="button"
                  color="brand"
                  variant="accent"
                  size="s"
                  end={<Icon name="arrow-right" size={14} />}
                  onClick={() => onOpenFileInReader(activeNode.filePath!)}
                >
                  이 문서 집중 읽기
                </Button>
              ) : activeNode.ontologyKey ? (
                <Button
                  color="brand"
                  variant="accent"
                  size="s"
                  end={<Icon name="arrow-right" size={14} />}
                  render={
                    <Link
                      to="/ontology/$entityKey"
                      params={{ entityKey: activeNode.ontologyKey }}
                    />
                  }
                >
                  온톨로지 상세 열기
                </Button>
              ) : null}
            </div>
          </>
        ) : null}
      </aside>
    </div>
  );
}
