import { Injectable, type OnModuleDestroy, type OnModuleInit } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import type { NextFunction, Request, Response } from 'express';
import { LatencyHistogram } from './latency-histogram';

@Injectable()
export class RuntimeMetricsService implements OnModuleInit, OnModuleDestroy {
  private readonly started = performance.now();
  private readonly latency = new LatencyHistogram();
  private readonly loop = monitorEventLoopDelay({ resolution: 20 });
  private readonly statuses = new Map<number, number>();
  private aborted = 0;

  onModuleInit() { this.loop.enable(); }
  onModuleDestroy() { this.loop.disable(); }

  middleware = (_request: Request, response: Response, next: NextFunction) => {
    response.setHeader('X-Request-Id', randomUUID());
    const started = performance.now();
    const isStream = () => String(response.getHeader('Content-Type')).startsWith('text/event-stream');
    response.once('finish', () => {
      if (isStream()) return;
      this.latency.observe(performance.now() - started);
      this.statuses.set(response.statusCode, (this.statuses.get(response.statusCode) ?? 0) + 1);
    });
    response.once('close', () => { if (!response.writableFinished && !isStream()) this.aborted++; });
    next();
  };

  snapshot() {
    const seconds = (performance.now() - this.started) / 1000;
    const latency = this.latency.snapshot();
    return { latency, statuses: Object.fromEntries(this.statuses), aborted: this.aborted,
      averageRps: latency.count / Math.max(seconds, 1), uptimeSeconds: seconds,
      eventLoopP95Ms: this.loop.count ? this.loop.percentile(95) / 1e6 : null,
      cpuMicroseconds: process.cpuUsage(), rssBytes: process.memoryUsage.rss(), heapBytes: process.memoryUsage().heapUsed };
  }
}
