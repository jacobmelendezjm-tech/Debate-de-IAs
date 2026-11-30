import { chatDeepSeek, makeChatHandler } from "@/lib/providers"

export const POST = makeChatHandler(chatDeepSeek)
