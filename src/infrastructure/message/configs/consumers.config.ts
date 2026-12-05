export const messageConsumersConfig: Record<string, string> = {
    botConnectingRequest: process.env.MESSAGE_CONSUMER_TOPIC_AI_CONNECTING_REQUEST ?? "bot.connecting-request",
    botLeaveRequest: process.env.MESSAGE_CONSUMER_TOPIC_BOT_LEAVE_REQUEST ?? "bot.leave-request",
};

export default messageConsumersConfig;
