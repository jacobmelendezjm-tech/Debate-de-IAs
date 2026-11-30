import { chatOllama, makeChatHandler } from "@/lib/providers"

export const POST = makeChatHandler(chatOllama)
