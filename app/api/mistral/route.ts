import { chatMistral, makeChatHandler } from "@/lib/providers"

export const POST = makeChatHandler(chatMistral)
