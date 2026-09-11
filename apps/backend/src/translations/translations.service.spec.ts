import {
  BadGatewayException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { TranslationsService } from './translations.service';

describe('TranslationsService', () => {
  const originalApiKey = process.env.GOOGLE_TRANSLATE_API_KEY;
  const originalFetch = global.fetch;

  beforeEach(() => {
    process.env.GOOGLE_TRANSLATE_API_KEY = 'test-google-translation-key';
    global.fetch = jest.fn();
  });

  afterAll(() => {
    process.env.GOOGLE_TRANSLATE_API_KEY = originalApiKey;
    global.fetch = originalFetch;
  });

  it('sends Vietnamese text to Google Cloud Translation and returns English text in order', async () => {
    const fetchMock = global.fetch as jest.Mock;
    fetchMock.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({
        data: { translations: [{ translatedText: 'Sofa' }, { translatedText: 'Natural wood frame' }] },
      }),
    });

    const result = await new TranslationsService().translateVietnameseToEnglish(['Ghế sofa', 'Khung gỗ tự nhiên']);

    expect(result).toEqual({ translations: ['Sofa', 'Natural wood frame'] });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.any(URL),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          q: ['Ghế sofa', 'Khung gỗ tự nhiên'],
          source: 'vi',
          target: 'en',
          format: 'text',
        }),
      }),
    );
  });

  it('rejects requests when the Google Cloud key has not been configured', async () => {
    delete process.env.GOOGLE_TRANSLATE_API_KEY;

    await expect(
      new TranslationsService().translateVietnameseToEnglish(['Ghế sofa']),
    ).rejects.toBeInstanceOf(ServiceUnavailableException);
  });

  it('does not accept malformed data from Google Cloud Translation', async () => {
    const fetchMock = global.fetch as jest.Mock;
    fetchMock.mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ data: { translations: [] } }),
    });

    await expect(
      new TranslationsService().translateVietnameseToEnglish(['Ghế sofa']),
    ).rejects.toBeInstanceOf(BadGatewayException);
  });
});
