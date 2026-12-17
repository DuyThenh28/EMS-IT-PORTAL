import { Metadata } from "next";
import { N8nWebhookSimulator } from "@/components/chatbot/N8nWebhookSimulator";

export const metadata: Metadata = {
  title: "Webhook Admin — IT Request Portal",
  description: "Trình quản lý & mô phỏng Webhook tích hợp n8n AI Chatbot",
};

export default function AdminN8nBotPage() {
  return <N8nWebhookSimulator />;
}
