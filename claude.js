require("dotenv").config();
const Anthropic = require("@anthropic-ai/sdk");
const readline = require("readline");


// We don't need the console.log key check anymore since it works!
const client = new Anthropic({
  apiKey: process.env.ANTHROPIC_API_KEY,
});

const rl = readline.createInterface({
  input: process.stdin,
  output: process.stdout,
});

// 1. Create an array to act as the chatbot's memory
let conversationHistory = []; 

async function chat() {
  rl.question("You: ", async (input) => {
    
    // 2. Push the user's new message into the memory bank
    conversationHistory.push({ role: "user", content: input });

    try {
      const response = await client.messages.create({
        model: "claude-sonnet-4-6", // The correct working model!
        max_tokens: 1024,
        messages: conversationHistory, // 3. Send the ENTIRE history to Claude
      });

      const reply = response.content[0].text;
      console.log("\nClaude:", reply, "\n");

      // 4. Push Claude's reply into the memory bank so it remembers it for next time
      conversationHistory.push({ role: "assistant", content: reply });

    } catch (err) {
      console.error("\n--- API Error Details ---");
      console.error("Message:", err.message);
      console.error("-------------------------\n");
    }
    
    chat();
  });
}

console.log("Chat initialized with memory. Type your message below.");
chat();