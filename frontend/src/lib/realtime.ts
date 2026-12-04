'use client';

import { useCallback, useEffect, useState } from 'react';
import { ApiError, openAuthenticatedWebSocket } from '@/lib/api-client';

export type RealtimeStatus = 'connecting' | 'online' | 'reconnecting' | 'offline';
export type RealtimeMessage = { event?: string; [key: string]: unknown };
type MessageListener = (message: RealtimeMessage) => void;
type StatusListener = (status: RealtimeStatus) => void;

/**
 * A single auto-healing WebSocket connection.
 *
 * The Go hub issues short-lived tickets, so a fresh ticket is requested on
 * every (re)connect. Reconnects use capped exponential backoff and also wake
 * up when the browser comes back online or the tab becomes visible again.
 */
export class RealtimeChannel {
  private socket: WebSocket | null = null;
  private status: RealtimeStatus = 'offline';
  private attempt = 0;
  private retryTimer: number | null = null;
  private connecting = false;
  private closed = false;
  private readonly messageListeners = new Set<MessageListener>();
  private readonly statusListeners = new Set<StatusListener>();
  private onOnline: (() => void) | null = null;
  private onVisible: (() => void) | null = null;

  get currentStatus(): RealtimeStatus { return this.status; }
  get isOpen(): boolean { return this.socket?.readyState === WebSocket.OPEN; }

  onMessage(listener: MessageListener): () => void {
    this.messageListeners.add(listener);
    return () => this.messageListeners.delete(listener);
  }

  onStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    listener(this.status);
    return () => this.statusListeners.delete(listener);
  }

  private setStatus(next: RealtimeStatus) {
    if (this.status === next) return;
    this.status = next;
    this.statusListeners.forEach((listener) => listener(next));
  }

  async connect(): Promise<void> {
    if (this.closed || this.connecting || this.isOpen) return;
    this.connecting = true;
    if (this.retryTimer !== null) { window.clearTimeout(this.retryTimer); this.retryTimer = null; }
    this.setStatus(this.attempt > 0 ? 'reconnecting' : 'connecting');

    try {
      const socket = await openAuthenticatedWebSocket();
      if (this.closed) { socket.close(); return; }
      this.socket = socket;

      socket.onopen = () => {
        this.attempt = 0;
        this.setStatus('online');
      };
      socket.onmessage = (event) => {
        try {
          const parsed = JSON.parse(String(event.data)) as RealtimeMessage;
          this.messageListeners.forEach((listener) => listener(parsed));
        } catch {
          // Ignore malformed frames; the hub's valid events still arrive.
        }
      };
      socket.onerror = () => this.setStatus('reconnecting');
      socket.onclose = () => {
        if (this.socket === socket) this.socket = null;
        if (!this.closed) this.scheduleReconnect();
      };
      this.bindEnvironment();
    } catch {
      if (!this.closed) this.scheduleReconnect();
    } finally {
      this.connecting = false;
    }
  }

  /** Wake an idle/failed connection immediately when conditions improve. */
  reconnectNow(): void {
    if (this.closed) return;
    this.attempt = 0;
    void this.connect();
  }

  /** Stop the socket without permanently retiring the channel. */
  disconnect(): void {
    if (this.closed) return;
    if (this.retryTimer !== null) { window.clearTimeout(this.retryTimer); this.retryTimer = null; }
    const socket = this.socket;
    this.socket = null;
    socket?.close();
    this.setStatus('offline');
  }

  /** Resolve when the socket is usable, with a hard timeout for UI feedback. */
  waitForOpen(timeoutMs = 8000): Promise<void> {
    if (this.isOpen) return Promise.resolve();
    return new Promise((resolve, reject) => {
      const timer = window.setTimeout(() => {
        unsubscribe();
        reject(new ApiError('The live connection timed out. Check your connection and try again.', 408));
      }, timeoutMs);
      const unsubscribe = this.onStatus((next) => {
        if (next === 'online' && this.isOpen) {
          window.clearTimeout(timer);
          unsubscribe();
          resolve();
        }
      });
    });
  }

  private scheduleReconnect(): void {
    if (this.closed || this.retryTimer !== null) return;
    this.setStatus('reconnecting');
    const delay = Math.min(30_000, 800 * 2 ** this.attempt) + Math.round(Math.random() * 400);
    this.attempt += 1;
    this.retryTimer = window.setTimeout(() => {
      this.retryTimer = null;
      void this.connect();
    }, delay);
  }

  private bindEnvironment(): void {
    if (this.onOnline || typeof window === 'undefined') return;
    this.onOnline = () => this.reconnectNow();
    this.onVisible = () => { if (document.visibilityState === 'visible' && !this.isOpen) this.reconnectNow(); };
    window.addEventListener('online', this.onOnline);
    document.addEventListener('visibilitychange', this.onVisible);
  }

  send(payload: RealtimeMessage): void {
    if (!this.isOpen) throw new ApiError('The live connection is still connecting. Try again in a moment.', 503);
    this.socket?.send(JSON.stringify(payload));
  }

  close(): void {
    this.closed = true;
    if (this.retryTimer !== null) { window.clearTimeout(this.retryTimer); this.retryTimer = null; }
    if (this.onOnline) window.removeEventListener('online', this.onOnline);
    if (this.onVisible) document.removeEventListener('visibilitychange', this.onVisible);
    this.onOnline = null;
    this.onVisible = null;
    const socket = this.socket;
    this.socket = null;
    socket?.close();
    this.messageListeners.clear();
    this.statusListeners.clear();
    this.setStatus('offline');
  }
}

/** React binding for a single auto-healing channel per component. */
export function useRealtime(autoConnect = true) {
  const [channel] = useState(() => new RealtimeChannel());
  const [status, setStatus] = useState<RealtimeStatus>('offline');

  useEffect(() => {
    const unsubscribe = channel.onStatus(setStatus);
    if (autoConnect) void channel.connect();
    return () => {
      unsubscribe();
      channel.close();
    };
  }, [autoConnect, channel]);

  const send = useCallback((payload: RealtimeMessage) => channel.send(payload), [channel]);
  const subscribe = useCallback((listener: MessageListener) => channel.onMessage(listener), [channel]);

  return { channel, status, send, subscribe };
}

export function realtimeLabel(status: RealtimeStatus): string {
  if (status === 'online') return 'Live';
  if (status === 'connecting') return 'Connecting';
  if (status === 'reconnecting') return 'Reconnecting';
  return 'Offline';
}
