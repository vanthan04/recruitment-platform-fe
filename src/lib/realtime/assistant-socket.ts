"use client";

import { io, type Socket } from "socket.io-client";
import { PUBLIC_BACKEND_URL } from "@/lib/constants/service";

let socket: Socket | null = null;

/**
 * The assistant widget's own connection to the backend's `/ws` namespace
 * (where `assistant:*` events arrive), authenticated by the same httpOnly
 * cookie as chat — see lib/realtime/socket.ts.
 *
 * Deliberately not the chat singleton: ChatProvider disconnects that one
 * when the user leaves the messages page, which would cut off an answer
 * the widget is still streaming. `forceNew` gives this one its own
 * connection, so neither side can close the other's.
 */
export function getAssistantSocket(): Socket {
  if (!socket) {
    socket = io(PUBLIC_BACKEND_URL ? `${PUBLIC_BACKEND_URL}/ws` : "/ws", {
      withCredentials: true,
      autoConnect: false,
      forceNew: true,
      reconnection: true,
      reconnectionDelay: 1000,
      reconnectionDelayMax: 10000,
    });
  }
  return socket;
}
