import type {MessageLoggerConfig} from '@shared/persistent-logger';

export const messagesConfig: MessageLoggerConfig = {
    service: process.env.APP_NAME ?? 'bot',
    index: process.env.ELASTIC_MESSAGES_INDEX ?? 'service-messages',
};

export default messagesConfig;
