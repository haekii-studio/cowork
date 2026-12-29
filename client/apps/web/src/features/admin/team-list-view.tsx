import { useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { UserAvatar } from "@/shared/ui/user-avatar";
import { CoworkEmptyState } from "@/shared/ui/cowork-empty-state";
import { Icon } from "@/shared/ui/icon";
import {
  resolveTeamColorStyle,
  resolveTeamExtras,
  type TeamTreeRow,
} from "./team-extras-adapter";

function DragHandleDots({ className = "" }: { className?: string }) {
  return (
    <span
      title="드래그해 순서 변경"
      aria-hidden="true"
      className={`inline-flex items-center justify-center shrink-0 text-[#C8C8D0] group-hover:text-quiet cursor-grab active:cursor-grabbing transition-colors ${className}`}
    >
      <svg width="10" height="14" viewBox="0 0 10 14" fill="currentColor">
        <circle cx="2.5" cy="2.5" r="1.1" />
        <circle cx="7.5" cy="2.5" r="1.1" />
        <circle cx="2.5" cy="7" r="1.1" />
        <circle cx="7.5" cy="7" r="1.1" />
        <circle cx="2.5" cy="11.5" r="1.1" />
        <circle cx="7.5" cy="11.5" r="1.1" />
      </svg>
    </span>
  );
}

interface TeamListViewProps {
  rows: readonly TeamTreeRow[];
  searchText: string;
  normalizedQuery: string;
  collapsedIds: ReadonlySet<string>;
  openMenuId: string | null;
  onToggleCollapse: (id: string) => void;
  onToggleMenu: (id: string | null) => void;
  onClearSearch: () => void;
  onCreateChild: (parentId: string) => void;
  onRequestDelete: (row: TeamTreeRow) => void;
  onSiblingDrop: (sourceId: string, targetId: string) => void;
}

/** 4-T / 4-TM 팀 트리 목록 뷰(데스크톱 오픈 테이블 + 모바일 리스트)입니다. */
export function TeamListView({
  rows,
  searchText,
  normalizedQuery,
  collapsedIds,
  openMenuId,
  onToggleCollapse,
  onToggleMenu,
  onClearSearch,
  onCreateChild,
  onRequestDelete,
  onSiblingDrop,
}: TeamListViewProps) {
  const navigate = useNavigate();
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);

  const emptySearchState = (
    <CoworkEmptyState
      kind="search"
      layout="compact"
      title={
        searchText.trim()
          ? `'${searchText.trim()}'에 맞는 팀이 없어요`
          : "일치하는 팀이 없어요"
      }
      description="다른 팀 이름, 슬러그, 리더 이름으로 다시 찾아보세요."
      actions={
        <button
          type="button"
          onClick={onClearSearch}
          className="cowork-btn-secondary h-9 px-3.5 text-[13px]"
        >
          <Icon name="refresh" size={14} />
          <span>검색어 초기화</span>
        </button>
      }
    />
  );

  return (
    <>
      {/* 데스크톱 오픈 캔버스 테이블 */}
      <div className="hidden md:block px-10 pb-12">
        <div className="-mx-3.5">
          <table className="cowork-table" aria-label="팀 목록">
            <thead>
              <tr>
                <th scope="col" className="w-[50%]">
                  팀
                </th>
                <th scope="col" className="w-[18%]">
                  리더
                </th>
                <th scope="col" className="w-[22%]">
                  멤버
                </th>
                <th scope="col" className="w-[10%] text-right">
                  <span className="sr-only">동작</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => {
                const { team, depth, hasChildren, ancestorHasNext, isLastChild } = row;
                const extras = resolveTeamExtras(team);
                const colorStyle = resolveTeamColorStyle(extras.colorHex);
                const isCollapsed = collapsedIds.has(team.id);
                const isDropTarget = dropTargetId === team.id && draggingId !== team.id;
                const showTreeLines = !normalizedQuery && depth > 0;
                const indentPx = showTreeLines ? 36 + (depth - 1) * 24 : 0;

                return (
                  <tr
                    key={team.id}
                    draggable={!normalizedQuery}
                    onDragStart={(e) => {
                      if (normalizedQuery) return;
                      setDraggingId(team.id);
                      e.dataTransfer.effectAllowed = "move";
                      e.dataTransfer.setData("text/plain", team.id);
                    }}
                    onDragOver={(e) => {
                      if (normalizedQuery || !draggingId || draggingId === team.id) return;
                      e.preventDefault();
                      e.dataTransfer.dropEffect = "move";
                      if (dropTargetId !== team.id) setDropTargetId(team.id);
                    }}
                    onDragLeave={() => {
                      if (dropTargetId === team.id) setDropTargetId(null);
                    }}
                    onDrop={(e) => {
                      e.preventDefault();
                      const sourceId = draggingId ?? e.dataTransfer.getData("text/plain");
                      setDraggingId(null);
                      setDropTargetId(null);
                      if (sourceId) onSiblingDrop(sourceId, team.id);
                    }}
                    onDragEnd={() => {
                      setDraggingId(null);
                      setDropTargetId(null);
                    }}
                    onClick={() => {
                      void navigate({
                        to: "/admin/teams/$teamId",
                        params: { teamId: team.publicId ?? team.id },
                      });
                    }}
                    className={`group cursor-pointer ${
                      draggingId === team.id ? "opacity-50" : ""
                    } ${isDropTarget ? "outline-2 outline-brand/50 -outline-offset-2" : ""}`}
                  >
                    <td className="relative">
                      {showTreeLines
                        ? ancestorHasNext.slice(0, -1).map((hasNext, idx) =>
                            hasNext ? (
                              <span
                                key={idx}
                                aria-hidden="true"
                                className="pointer-events-none absolute top-0 bottom-0 w-[1.25px] bg-[#D0D0D8]"
                                style={{ left: `${47 + idx * 24}px` }}
                              />
                            ) : null,
                          )
                        : null}
                      {showTreeLines ? (
                        <>
                          <svg
                            className="pointer-events-none absolute top-0 text-[#D0D0D8]"
                            style={{ left: `${47 + (depth - 1) * 24}px` }}
                            width="26"
                            height="37"
                            viewBox="0 0 26 37"
                            fill="none"
                            aria-hidden="true"
                          >
                            <path
                              d="M1 0V27A9 9 0 0 0 10 36H24"
                              stroke="currentColor"
                              strokeWidth="1.25"
                              strokeLinecap="round"
                            />
                          </svg>
                          {!isLastChild ? (
                            <span
                              aria-hidden="true"
                              className="pointer-events-none absolute top-[28px] bottom-0 w-[1.25px] bg-[#D0D0D8]"
                              style={{ left: `${47 + (depth - 1) * 24}px` }}
                            />
                          ) : null}
                        </>
                      ) : null}

                      <div className="flex items-center gap-2 min-w-0">
                        <span
                          onClick={(e) => e.stopPropagation()}
                          className="inline-flex shrink-0"
                        >
                          <DragHandleDots className="w-4 h-5" />
                        </span>

                        {showTreeLines ? (
                          <span
                            className="shrink-0"
                            style={{ width: `${indentPx}px` }}
                            aria-hidden="true"
                          />
                        ) : hasChildren && !normalizedQuery ? (
                          <button
                            type="button"
                            aria-label={isCollapsed ? "하위 팀 펼치기" : "하위 팀 접기"}
                            aria-expanded={!isCollapsed}
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleCollapse(team.id);
                            }}
                            className="w-5 h-5 rounded-[4px] inline-flex items-center justify-center text-quiet hover:text-normal hover:bg-surface-hover active:bg-surface-active shrink-0 transition-colors"
                          >
                            <Icon
                              name={isCollapsed ? "chevron-right" : "chevron-down"}
                              size={13}
                            />
                          </button>
                        ) : (
                          <span className="w-5 h-5 shrink-0" aria-hidden="true" />
                        )}

                        {extras.icon ? (
                          <Icon
                            name={extras.icon}
                            size={17}
                            style={{ color: colorStyle.solid }}
                          />
                        ) : (
                          <span
                            className="w-2.5 h-2.5 rounded-full shrink-0 mx-[3.5px]"
                            style={{ backgroundColor: colorStyle.solid }}
                            aria-hidden="true"
                          />
                        )}

                        <div className="flex flex-col min-w-0 gap-0.5 pl-0.5">
                          <div className="flex items-center gap-2 min-w-0">
                            <span className="text-[14px] leading-5 font-semibold text-normal truncate">
                              {team.name}
                            </span>
                            <span
                              className="inline-flex items-center h-[22px] px-2 rounded-selector text-[11.5px] leading-4 font-medium shrink-0"
                              style={{ backgroundColor: colorStyle.bg, color: colorStyle.fg }}
                            >
                              @{team.slug}
                            </span>
                          </div>
                          {team.description ? (
                            <span className="text-[12.5px] leading-4 text-quiet truncate">
                              {team.description}
                            </span>
                          ) : null}
                        </div>
                      </div>
                    </td>

                    <td>
                      {team.leadUser ? (
                        <div className="flex items-center gap-2 min-w-0">
                          <UserAvatar
                            seed={team.leadUser.email || team.leadUser.id}
                            member={team.leadUser.avatarMember}
                            avatarStyle={team.leadUser.avatarStyle}
                            bgColor={team.leadUser.avatarBgColor}
                            avatarUrl={team.leadUser.avatarUrl}
                            dominantColor={team.leadUser.avatarDominantColor}
                            size={24}
                          />
                          <span className="text-[12.5px] font-medium text-normal truncate">
                            {team.leadUser.displayName}
                          </span>
                        </div>
                      ) : (
                        <span className="text-[12.5px] text-quiet">미지정</span>
                      )}
                    </td>

                    <td>
                      <div className="flex items-center gap-2.5">
                        {team.members.length > 0 ? (
                          <div className="flex items-center -space-x-1 shrink-0">
                            {team.members.slice(0, 4).map((m) => (
                              <UserAvatar
                                key={m.userId}
                                seed={m.email || m.userId}
                                member={m.avatarMember}
                                avatarStyle={m.avatarStyle}
                                bgColor={m.avatarBgColor}
                                avatarUrl={m.avatarUrl}
                                dominantColor={m.avatarDominantColor}
                                size={28}
                                name={m.displayName}
                                className="ring-2 ring-[var(--hkui-sys-color-surface-default)] rounded-full"
                              />
                            ))}
                          </div>
                        ) : null}
                        <span className="text-[12.5px] text-quiet tabular-nums whitespace-nowrap">
                          {team.memberCount}명
                        </span>
                      </div>
                    </td>

                    <td
                      className="text-right relative"
                      data-team-menu-root=""
                      onClick={(e) => e.stopPropagation()}
                    >
                      <button
                        type="button"
                        aria-label={`${team.name} 메뉴`}
                        onClick={() => onToggleMenu(openMenuId === team.id ? null : team.id)}
                        className="inline-flex items-center justify-center w-8 h-8 rounded-selector text-quiet hover:text-normal hover:bg-surface-hover active:bg-surface-active transition-colors"
                      >
                        <Icon name="menu-dots-vertical" variant="solid" size={17} />
                      </button>

                      {openMenuId === team.id ? (
                        <div className="cowork-menu-popover absolute right-3.5 top-[48px] z-30">
                          <Link
                            to="/admin/teams/$teamId"
                            params={{ teamId: team.publicId ?? team.id }}
                            onClick={() => onToggleMenu(null)}
                            className="cowork-menu-item no-underline"
                          >
                            <Icon name="edit" size={14} />
                            <span>상세 보기</span>
                          </Link>
                          <button
                            type="button"
                            onClick={() => {
                              onToggleMenu(null);
                              onCreateChild(team.id);
                            }}
                            className="cowork-menu-item"
                          >
                            <Icon name="plus" size={14} />
                            <span>하위 팀 추가</span>
                          </button>
                          <button
                            type="button"
                            data-danger=""
                            onClick={() => {
                              onToggleMenu(null);
                              onRequestDelete(row);
                            }}
                            className="cowork-menu-item"
                          >
                            <Icon name="trash" size={14} />
                            <span>삭제</span>
                          </button>
                        </div>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>

          {rows.length === 0 ? <div className="pt-4">{emptySearchState}</div> : null}
        </div>
      </div>

      {/* 모바일 팀 목록 (4-TM) */}
      <div className="md:hidden pb-10">
        {rows.length === 0 ? (
          <div className="px-5 pt-4">{emptySearchState}</div>
        ) : (
          <ul aria-label="팀 목록" className="flex flex-col pt-1">
            {rows.map((row, idx) => {
              const { team, depth, hasChildren, isLastChild } = row;
              const extras = resolveTeamExtras(team);
              const colorStyle = resolveTeamColorStyle(extras.colorHex);
              const isCollapsed = collapsedIds.has(team.id);
              const showTreeLines = !normalizedQuery && depth > 0;
              const isLastRow = idx === rows.length - 1;

              return (
                <li
                  key={team.id}
                  draggable={!normalizedQuery}
                  onDragStart={(e) => {
                    if (normalizedQuery) return;
                    setDraggingId(team.id);
                    e.dataTransfer.setData("text/plain", team.id);
                  }}
                  onDragOver={(e) => {
                    if (normalizedQuery || !draggingId || draggingId === team.id) return;
                    e.preventDefault();
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const sourceId = draggingId ?? e.dataTransfer.getData("text/plain");
                    setDraggingId(null);
                    if (sourceId) onSiblingDrop(sourceId, team.id);
                  }}
                  onDragEnd={() => setDraggingId(null)}
                >
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => {
                      void navigate({
                        to: "/admin/teams/$teamId",
                        params: { teamId: team.publicId ?? team.id },
                      });
                    }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        void navigate({
                          to: "/admin/teams/$teamId",
                          params: { teamId: team.publicId ?? team.id },
                        });
                      }
                    }}
                    className="relative pl-3.5 pr-5 py-4 flex items-center justify-between gap-3 hover:bg-surface-hover active:bg-surface-active transition-colors cursor-pointer"
                  >
                    {showTreeLines ? (
                      <>
                        <svg
                          className="pointer-events-none absolute left-[43px] top-0 text-[#D0D0D8]"
                          width="21"
                          height="37"
                          viewBox="0 0 21 37"
                          fill="none"
                          aria-hidden="true"
                        >
                          <path
                            d="M1 0V28A8 8 0 0 0 9 36H19"
                            stroke="currentColor"
                            strokeWidth="1.25"
                            strokeLinecap="round"
                          />
                        </svg>
                        {!isLastChild ? (
                          <span
                            aria-hidden="true"
                            className="pointer-events-none absolute left-[43px] top-[28px] bottom-0 w-[1.25px] bg-[#D0D0D8]"
                          />
                        ) : null}
                      </>
                    ) : null}

                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <DragHandleDots className="w-3.5 h-5" />
                      {showTreeLines ? (
                        <span
                          className="shrink-0"
                          style={{ width: `${28 + Math.max(0, depth - 1) * 12}px` }}
                          aria-hidden="true"
                        />
                      ) : hasChildren && !normalizedQuery ? (
                        <button
                          type="button"
                          aria-label={isCollapsed ? "하위 팀 펼치기" : "하위 팀 접기"}
                          onClick={(e) => {
                            e.stopPropagation();
                            onToggleCollapse(team.id);
                          }}
                          className="w-5 h-5 -ml-0.5 rounded-[4px] inline-flex items-center justify-center text-quiet hover:text-normal hover:bg-surface-hover active:bg-surface-active transition-colors cursor-pointer shrink-0"
                        >
                          <Icon
                            name={isCollapsed ? "chevron-right" : "chevron-down"}
                            size={13}
                          />
                        </button>
                      ) : (
                        <span className="w-4 h-4 shrink-0" aria-hidden="true" />
                      )}

                      {extras.icon ? (
                        <Icon
                          name={extras.icon}
                          size={17}
                          style={{ color: colorStyle.solid }}
                        />
                      ) : (
                        <span
                          className="w-2.5 h-2.5 rounded-full shrink-0 mx-[3.5px]"
                          style={{ backgroundColor: colorStyle.solid }}
                          aria-hidden="true"
                        />
                      )}

                      <div className="flex flex-col min-w-0 gap-0.5 pl-0.5">
                        <div className="flex items-center gap-1.5 min-w-0">
                          <span className="text-[14px] leading-5 font-semibold text-normal truncate">
                            {team.name}
                          </span>
                          <span
                            className="inline-flex items-center h-[22px] px-2 rounded-selector text-[11.5px] leading-4 font-medium shrink-0"
                            style={{ backgroundColor: colorStyle.bg, color: colorStyle.fg }}
                          >
                            @{team.slug}
                          </span>
                        </div>
                        <span className="text-[12px] leading-4 text-quiet truncate">
                          리더 {team.leadUser?.displayName ?? "미지정"} · {team.memberCount}명
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      {team.members.length > 0 ? (
                        <div className="flex items-center -space-x-1">
                          {team.members.slice(0, 2).map((m) => (
                            <UserAvatar
                              key={m.userId}
                              seed={m.email || m.userId}
                              member={m.avatarMember}
                              avatarStyle={m.avatarStyle}
                              bgColor={m.avatarBgColor}
                              avatarUrl={m.avatarUrl}
                              dominantColor={m.avatarDominantColor}
                              size={24}
                              className="ring-2 ring-[var(--hkui-sys-color-surface-default)] rounded-full"
                            />
                          ))}
                        </div>
                      ) : null}
                      <Icon name="chevron-right" size={15} className="text-quiet/75" />
                    </div>
                  </div>
                  {!isLastRow ? (
                    <div className="ml-[60px] mr-5 h-px bg-surface/70" />
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
