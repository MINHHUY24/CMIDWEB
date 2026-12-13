import { findCassoPaymentCode } from './casso.config';

describe('Casso payment reference parsing', () => {
  it('finds an automatic code inside common bank prefixes and suffixes', () => {
    expect(
      findCassoPaymentCode(
        'FT26335. CMID001122334455667788. chuyen khoan thanh cong',
      ),
    ).toBe('CMID001122334455667788');
  });

  it('keeps a legacy test-mode reference visible for manual review', () => {
    expect(findCassoPaymentCode('CMIDf4b97af63d924a49b86c')).toBe(
      'CMIDF4B97AF63D924A49B86C',
    );
  });

  it('rejects ambiguous or malformed references', () => {
    expect(
      findCassoPaymentCode('CMID001122334455667788 CMID889900112233445566'),
    ).toBeUndefined();
    expect(findCassoPaymentCode('NOI DUNG SAI')).toBeUndefined();
    expect(findCassoPaymentCode('CMID001122334455667788 SEVQR001122334455667788')).toBeUndefined();
  });
});
