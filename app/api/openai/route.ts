import { chatOpenAI, makeChatHandler } from "@/lib/providers"

export const POST = makeChatHandler(chatOpenAI)
