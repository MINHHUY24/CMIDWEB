import {
  BadGatewayException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';

type GoogleTranslationResponse = {
  data?: {
    translations?: Array<{
      translatedText?: unknown;
    }>;
  };
};

@Injectable()
export class TranslationsService {
  async translateVietnameseToEnglish(texts: string[]) {
    const apiKey = process.env.GOOGLE_TRANSLATE_API_KEY?.trim();

    if (!apiKey || apiKey.startsWith('replace-with-')) {
      throw new ServiceUnavailableException(
        'Google Cloud Translation chưa được cấu hình trên máy chủ.',
      );
    }

    const url = new URL(
      'https://translation.googleapis.com/language/translate/v2',
    );
    url.searchParams.set('key', apiKey);

    let response: Response;

    try {
      response = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          q: texts,
          source: 'vi',
          target: 'en',
          format: 'text',
        }),
      });
    } catch {
      throw new ServiceUnavailableException(
        'Không thể kết nối tới Google Cloud Translation.',
      );
    }

    if (!response.ok) {
      throw new BadGatewayException(
        'Google Cloud Translation không thể hoàn tất bản dịch. Vui lòng thử lại.',
      );
    }

    let payload: GoogleTranslationResponse;

    try {
      payload = (await response.json()) as GoogleTranslationResponse;
    } catch {
      throw new BadGatewayException(
        'Google Cloud Translation trả về dữ liệu không hợp lệ.',
      );
    }

    const translations = payload.data?.translations?.map(
      (item) => item.translatedText,
    );

    if (
      !translations ||
      translations.length !== texts.length ||
      translations.some((text) => typeof text !== 'string')
    ) {
      throw new BadGatewayException(
        'Google Cloud Translation trả về dữ liệu không hợp lệ.',
      );
    }

    return { translations };
  }
}
