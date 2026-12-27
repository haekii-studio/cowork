import type { ChatMention } from "../../messaging.facade";

/**
 * 팀 채팅방의 슬래시(/명령) 파싱과 @핸들/@이름 기반 에이전트 호출 대상을 결정하는 순수 도메인 정책입니다.
 */
export class RoomCommandPolicy {
  private static readonly COMMAND_PATTERN = /^\/([a-zA-Z0-9가-힣_-]{1,32})(?:\s+([\s\S]*))?$/;

  private static readonly BUILTIN_DIRECTIVES: Readonly<Record<string, string>> = {
    요약: "최근 대화 흐름, 합의된 결정 사항, 후속 할 일을 항목별로 간결하게 요약하세요.",
    summary: "최근 대화 흐름, 합의된 결정 사항, 후속 할 일을 항목별로 간결하게 요약하세요.",
    온톨로지:
      "ontology_search · ontology_get · ontology_impact 도구로 근거 entityKey를 확인한 뒤 답변하세요.",
    지식:
      "ontology_search · ontology_get · ontology_impact 도구로 근거 entityKey를 확인한 뒤 답변하세요.",
    ontology:
      "ontology_search · ontology_get · ontology_impact 도구로 근거 entityKey를 확인한 뒤 답변하세요.",
    스킬: "catalog_search · catalog_get_skill 도구로 관련 스킬이나 문서를 찾아 안내하세요.",
    skill: "catalog_search · catalog_get_skill 도구로 관련 스킬이나 문서를 찾아 안내하세요.",
    기억: "이 대화방의 공유 기억만 조회(memory_search)하거나 합의한 내용을 방 공유 기억에 저장(memory_save)하세요. 개인 기억은 절대 사용하지 마세요.",
    메모: "이 대화방의 공유 기억만 조회(memory_search)하거나 합의한 내용을 방 공유 기억에 저장(memory_save)하세요. 개인 기억은 절대 사용하지 마세요.",
    memory:
      "이 대화방의 공유 기억만 조회(memory_search)하거나 합의한 내용을 방 공유 기억에 저장(memory_save)하세요. 개인 기억은 절대 사용하지 마세요.",
    일정: "이 대화방의 예약 일정을 조회(schedule_list)하거나 요청에 맞춰 일정 등록(schedule_create)을 수행하세요.",
    schedule:
      "이 대화방의 예약 일정을 조회(schedule_list)하거나 요청에 맞춰 일정 등록(schedule_create)을 수행하세요.",
    도움: "이 대화방에서 사용할 수 있는 슬래시 명령(/요약, /온톨로지, /스킬, /기억, /일정, /도움)과 @멘션 호출 방법을 간결하게 안내하세요.",
    help: "이 대화방에서 사용할 수 있는 슬래시 명령(/요약, /온톨로지, /스킬, /기억, /일정, /도움)과 @멘션 호출 방법을 간결하게 안내하세요.",
  };

  static parse(bodyText: string): ParsedRoomCommand | null {
    const trimmed = bodyText.trim();
    if (!trimmed.startsWith("/") || trimmed.startsWith("//")) {
      return null;
    }
    const match = RoomCommandPolicy.COMMAND_PATTERN.exec(trimmed);
    if (!match || !match[1]) {
      return null;
    }
    const rawCommand = match[1];
    const command = rawCommand.toLowerCase();
    const args = (match[2] ?? "").trim();
    const directive = RoomCommandPolicy.BUILTIN_DIRECTIVES[command] ?? null;

    return {
      rawCommand,
      command,
      args,
      isBuiltin: directive !== null,
      directive,
    };
  }

  static resolveGroupBotTriggers(params: {
    bodyText: string;
    mentions: ReadonlyArray<ChatMention>;
    bots: ReadonlyArray<GroupBotCandidate>;
    primaryBotId: string | null;
    defaultBotIds: ReadonlyArray<string>;
    replyToBotId?: string | null;
  }): GroupBotTriggerDecision[] {
    if (params.bots.length === 0) return [];

    const botsById = new Map(params.bots.map((b) => [b.id, b]));
    const decisions = new Map<string, GroupBotTriggerDecision>();

    for (const mention of params.mentions) {
      if (mention.kind === "bot" && botsById.has(mention.id)) {
        decisions.set(mention.id, {
          botId: mention.id,
          triggerType: "mention",
          commandDirective: null,
        });
      }
    }

    for (const bot of params.bots) {
      if (decisions.has(bot.id)) continue;
      if (RoomCommandPolicy.mentionsBotInText(params.bodyText, bot)) {
        decisions.set(bot.id, {
          botId: bot.id,
          triggerType: "mention",
          commandDirective: null,
        });
      }
    }

    // 명시적으로 다른 봇을 멘션하지 않은 상태에서 에이전트 메시지에 답장하면 해당 에이전트를 자동 호출합니다.
    if (
      decisions.size === 0 &&
      params.replyToBotId &&
      botsById.has(params.replyToBotId)
    ) {
      decisions.set(params.replyToBotId, {
        botId: params.replyToBotId,
        triggerType: "mention",
        commandDirective: null,
      });
    }

    const parsed = RoomCommandPolicy.parse(params.bodyText);
    if (!parsed) {
      return Array.from(decisions.values());
    }

    const handleMatchedBot = params.bots.find((bot) => {
      const normalizedHandle = RoomCommandPolicy.normalizeHandle(bot.handle);
      return normalizedHandle !== null && normalizedHandle === parsed.command;
    });

    if (handleMatchedBot) {
      decisions.set(handleMatchedBot.id, {
        botId: handleMatchedBot.id,
        triggerType: "command",
        commandDirective:
          parsed.directive ??
          `사용자가 '/${parsed.rawCommand}' 명령으로 직접 호출했습니다. 요청 내용을 간결하게 처리하세요.`,
      });
      return Array.from(decisions.values());
    }

    if (!parsed.isBuiltin) {
      return Array.from(decisions.values());
    }

    if (decisions.size > 0) {
      for (const [botId, existing] of decisions.entries()) {
        decisions.set(botId, {
          ...existing,
          triggerType: "command",
          commandDirective: parsed.directive,
        });
      }
      return Array.from(decisions.values());
    }

    const fallbackBot = RoomCommandPolicy.pickDefaultBotForCommand(
      params.bots,
      params.primaryBotId,
      params.defaultBotIds,
    );
    if (fallbackBot) {
      decisions.set(fallbackBot.id, {
        botId: fallbackBot.id,
        triggerType: "command",
        commandDirective: parsed.directive,
      });
    }
    return Array.from(decisions.values());
  }

  private static mentionsBotInText(bodyText: string, bot: GroupBotCandidate): boolean {
    const trimmedName = bot.name.trim();
    if (trimmedName && RoomCommandPolicy.containsBoundaryToken(bodyText, trimmedName, false)) {
      return true;
    }
    const handle = RoomCommandPolicy.normalizeHandle(bot.handle);
    if (handle && RoomCommandPolicy.containsBoundaryToken(bodyText, handle, true)) {
      return true;
    }
    return false;
  }

  private static containsBoundaryToken(
    text: string,
    token: string,
    caseInsensitive: boolean,
  ): boolean {
    const escaped = token.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    // 이메일 주소(a@hq.com)가 멘션으로 오탐되지 않도록 앞뒤 경계를 검사합니다.
    const flags = caseInsensitive ? "i" : "";
    const regex = new RegExp(`(?:^|[\\s([{"',])@${escaped}(?=$|[\\s)\\]}"',.:;!?])`, flags);
    return regex.test(text);
  }

  private static normalizeHandle(raw: string | null | undefined): string | null {
    if (!raw) return null;
    const cleaned = raw.trim().replace(/^@+/, "").toLowerCase();
    return cleaned.length > 0 ? cleaned : null;
  }

  private static pickDefaultBotForCommand(
    bots: ReadonlyArray<GroupBotCandidate>,
    primaryBotId: string | null,
    defaultBotIds: ReadonlyArray<string>,
  ): GroupBotCandidate | null {
    if (primaryBotId) {
      const primary = bots.find((b) => b.id === primaryBotId);
      if (primary) return primary;
    }
    for (const defId of defaultBotIds) {
      const found = bots.find((b) => b.id === defId);
      if (found) return found;
    }
    const hqBot = bots.find((b) => RoomCommandPolicy.normalizeHandle(b.handle) === "hq");
    if (hqBot) return hqBot;
    const orgBot = bots.find((b) => b.scope === "org" || b.scope === "team");
    if (orgBot) return orgBot;
    return bots[0] ?? null;
  }
}

export interface ParsedRoomCommand {
  rawCommand: string;
  command: string;
  args: string;
  isBuiltin: boolean;
  directive: string | null;
}

export interface GroupBotCandidate {
  id: string;
  name: string;
  handle: string | null;
  scope: "personal" | "team" | "org";
}

export interface GroupBotTriggerDecision {
  botId: string;
  triggerType: "mention" | "command";
  commandDirective: string | null;
}
