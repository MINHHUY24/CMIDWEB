import { Injectable, type MessageEvent } from '@nestjs/common';
import { filter, interval, map, merge, Subject, type Observable } from 'rxjs';

@Injectable()
export class InquiriesRealtimeService {
  private readonly changes = new Subject<Array<number | null>>();

  publish(affectedOwners: Array<number | null>) {
    this.changes.next(affectedOwners);
  }

  streamFor(ownerId: number | undefined, includeUnassigned: boolean): Observable<MessageEvent> {
    return merge(
      this.changes.pipe(
        filter((owners) => ownerId === undefined || owners.includes(ownerId)
          || (includeUnassigned && owners.includes(null))),
        map(() => ({ type: 'inquiries.changed', data: {} })),
      ),
      interval(25_000).pipe(map(() => ({ type: 'heartbeat', data: {} }))),
    );
  }
}
