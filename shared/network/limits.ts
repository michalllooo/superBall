/**
 * Shared technical safety ceilings and validation constants enforced
 * authoritatively on the server and mirrored in the client UI.
 */

export const MAX_BOTS_PER_ROOM = 10;
export const MAX_BOTS_PER_TEAM = 5;
export const MAX_PLAYERS_PER_ROOM = 28;
export const MAX_ACTIVE_ROOMS = 60;
export const MAX_CONNECTIONS_PER_IP = 8;
export const MAX_WS_PAYLOAD_BYTES = 16 * 1024; // 16 KB

export const MAX_NICK_LEN = 16;
export const MAX_AVATAR_GRAPHEMES = 2;
export const MAX_ROOM_NAME_LEN = 32;
export const MAX_PASSWORD_LEN = 32;
export const MAX_CHAT_LEN = 150;
