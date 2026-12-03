const limits = [1, 5, 10, 25, 50, 100, 200, 350, 500, 750, 1000, 2000, 5000, 15_000, 45_000];

export class LatencyHistogram {
  private readonly counts = Array<number>(limits.length + 1).fill(0);
  private count = 0;
  private max = 0;

  observe(ms: number) {
    const index = limits.findIndex((limit) => ms <= limit);
    this.counts[index < 0 ? limits.length : index]++;
    this.count++;
    this.max = Math.max(this.max, ms);
  }

  snapshot() {
    const percentile = (q: number) => {
      if (!this.count) return null;
      let running = 0;
      const index = this.counts.findIndex((count) => (running += count) >= Math.ceil(this.count * q));
      return Math.min(limits[index] ?? this.max, this.max);
    };
    return { count: this.count, p50UpperMs: percentile(0.50), p95UpperMs: percentile(0.95), p99UpperMs: percentile(0.99), maxMs: this.max };
  }
}
