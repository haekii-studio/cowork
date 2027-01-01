-- 일정 참석자 RSVP(수락/미정/거절) 기능 제거 (멱등)
ALTER TABLE calendar_event_attendees
  DROP COLUMN IF EXISTS status;
