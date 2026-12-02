import express from "express";
import { GoogleGenerativeAI } from "@google/generative-ai";

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 10000;
const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const TELEGRAM_BOT_TOKEN = process.env.TELEGRAM_BOT_TOKEN || "";

const genAI = new GoogleGenerativeAI(GEMINI_API_KEY);
const model = genAI.getGenerativeModel({ model: "gemini-1.5-flash" });

// ===== LOG =====
function log(msg: string) {
  console.log(`[${new Date().toLocaleTimeString("vi-VN")}] ${msg}`);
}

// ===== 1. HÀM TÍNH LÃI THẬT - TOOL =====
// Lãi cơ bản 7%, có giới thiệu + 2.6% = 9.6%
function tinhLai(soTien: number, coGioiThieu: boolean) {
  let laiSuat = 7;
  if (coGioiThieu) {
    laiSuat = 9.6;
  }
  const tienLai = Math.round((soTien * laiSuat) / 100);
  return { soTien, coGioiThieu, laiSuat, tienLai };
}

// ===== 2. ĐỊNH NGHĨA TOOL CHO GEMINI HIỂU =====
const tools: any = [
  {
    functionDeclarations: [
      {
        name: "tinhLai",
        description:
          "Tính lãi suất gửi tiết kiệm. Dùng khi khách hỏi gửi tiền được bao nhiêu lãi, gửi bao nhiêu, lãi bao nhiêu.",
        parameters: {
          type: "OBJECT",
          properties: {
            soTien: {
              type: "NUMBER",
              description:
                "Số tiền khách gửi, đơn vị VND. VD 200 triệu = 200000000, 500 triệu = 500000000, 1 tỷ = 1000000000",
            },
            coGioiThieu: {
              type: "BOOLEAN",
              description:
                "true nếu khách có người giới thiệu, có coupon, có thêm người giới thiệu. false nếu khách nói không có, không ai giới thiệu, không có coupon",
            },
          },
          required: ["soTien", "coGioiThieu"],
        },
      },
    ],
  },
];

// ===== 3. GỬI TIN VỀ TELEGRAM =====
async function guiTelegram(chatId: number, text: string) {
  if (!TELEGRAM_BOT_TOKEN) return;
  await fetch(`https://api.telegram.org/bot${TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text: text }),
  });
}

// ===== 4. XỬ LÝ CÂU HỎI BẰNG TOOL =====
async function xuLyCauHoi(cau: string): Promise<string> {
  log(`TELEGRAM - Khach hoi: ${cau}`);

  // Gọi Gemini kèm Tool
  const result = await model.generateContent({
    contents: [{ role: "user", parts: [{ text: cau }] }],
    tools: tools,
  });

  const response = result.response;
  const candidates: any = (response as any).candidates || [];
  const parts = candidates[0]?.content?.parts || [];

  // Tìm xem AI có gọi Tool không
  const functionCall = parts.find((p: any) => p.functionCall)?.functionCall;

  if (functionCall && functionCall.name === "tinhLai") {
    const args = functionCall.args || {};
    const soTien = Number(args.soTien) || 0;
    const coGT = Boolean(args.coGioiThieu);

    log(`KET QUA - soTien: ${soTien} - coGT: ${coGT}`);

    const kq = tinhLai(soTien, coGT);

    log(`KET QUA - lai: ${kq.laiSuat}% - tienLai: ${kq.tienLai}`);

    const soTienText = kq.soTien.toLocaleString("vi-VN") + "đ";
    const tienLaiText = kq.tienLai.toLocaleString("vi-VN") + "đ";

    if (kq.coGioiThieu) {
      return `Dạ, em tính cho chị rồi ạ! 📝\nChị gửi: ${soTienText}\nLãi suất: ${kq.laiSuat}%/năm 📈\nTiền lãi 1 năm: ${tienLaiText} 💰\n\nĐã có coupon giới thiệu 2.6% rồi chị ạ.\nChị có muốn em tính thêm trường hợp khác cho chị không ạ?`;
    } else {
      return `Dạ, em tính cho chị rồi ạ! 📝\nChị gửi: ${soTienText}\nLãi suất: ${kq.laiSuat}%/năm 📈\nTiền lãi 1 năm: ${tienLaiText} 💰\n\nChị chưa có coupon giới thiệu ạ. Nếu chị có người giới thiệu, lãi sẽ lên 9.6%/năm đó chị.\nChị có muốn em tính thêm trường hợp khác cho chị không ạ?`;
    }
  }

  // Nếu AI không gọi Tool, lấy text thường
  const text = response.text();
  log(`AI tra loi thuong: ${text}`);
  return text || "Dạ chị hỏi lại giúp em là gửi bao nhiêu ạ?";
}

// ===== 5. ROUTE WEB - ĐỂ RENDER CHECK LIVE =====
app.get("/", (req, res) => {
  res.send("Bot Agent Ngan Hang dang chay! - Bai 13 Tool");
});

// ===== 6. ROUTE TELEGRAM WEBHOOK =====
app.post("/telegram", async (req, res) => {
  try {
    const message = req.body.message;
    if (!message || !message.text) {
      res.send("ok");
      return;
    }

    const chatId = message.chat.id;
    const cau = message.text;

    // Bỏ qua lệnh /start
    if (cau === "/start") {
      await guiTelegram(
        chatId,
        "Dạ em chào chị ạ! Em là trợ lý ngân hàng. Chị muốn gửi bao nhiêu ạ? VD: Gửi 200 triệu có người giới thiệu"
      );
      res.send("ok");
      return;
    }

    const traLoi = await xuLyCauHoi(cau);
    await guiTelegram(chatId, traLoi);
    res.send("ok");
  } catch (e: any) {
    log(`LOI TELEGRAM: ${e.message}`);
    res.send("ok");
  }
});

app.listen(PORT, () => {
  log(`Server dang chay port ${PORT}`);
});