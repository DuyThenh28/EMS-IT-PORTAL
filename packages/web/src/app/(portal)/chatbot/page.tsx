import { Metadata } from "next";
import { N8nChatView } from "@/components/chatbot/N8nChatView";

export const metadata: Metadata = {
  title: "n8n AI Chatbot — IT Request Portal",
  description: "Trợ lý ảo thông minh n8n hỗ trợ tạo và tra cứu yêu cầu IT tự động",
};

export default function ChatbotPage() {
  return <N8nChatView />;
}
