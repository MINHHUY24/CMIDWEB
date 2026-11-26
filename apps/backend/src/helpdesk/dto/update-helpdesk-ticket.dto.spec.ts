import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { UpdateHelpdeskTicketDto } from './update-helpdesk-ticket.dto';

describe('UpdateHelpdeskTicketDto teamId', () => {
  it('trims team IDs and accepts clearing the assignment', () => {
    const assigned = plainToInstance(UpdateHelpdeskTicketDto, {
      teamId: ' IT ',
    });
    const cleared = plainToInstance(UpdateHelpdeskTicketDto, { teamId: '' });

    expect(assigned.teamId).toBe('IT');
    expect(cleared.teamId).toBeNull();
    expect(validateSync(assigned)).toHaveLength(0);
    expect(validateSync(cleared)).toHaveLength(0);
  });

  it('rejects an object in place of a team ID', () => {
    const dto = plainToInstance(UpdateHelpdeskTicketDto, {
      teamId: { id: 'IT' },
    });

    expect(validateSync(dto).map(({ property }) => property)).toEqual([
      'teamId',
    ]);
  });
});
