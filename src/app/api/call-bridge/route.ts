import { NextRequest, NextResponse } from 'next/server';
import twilio from 'twilio';
import { config } from 'dotenv';
config({ path: '.env' });

export async function POST(req: NextRequest) {
  const { userPhone } = await req.json() as { userPhone: string };

  if (!userPhone) {
    return NextResponse.json({ error: 'userPhone is required' }, { status: 400 });
  }

  const client = twilio(
    process.env.TWILIO_ACCOUNT_SID!,
    process.env.TWILIO_AUTH_TOKEN!,
  );

  // Build inline TwiML: whisper to helpdesk agent then bridge to user
  const twiml = new twilio.twiml.VoiceResponse();
  twiml.say({ voice: 'Polly.Joanna' }, 'Connecting chatbot escalation. Please hold.');
  twiml.dial().number(userPhone);

  const call = await client.calls.create({
    to: process.env.HELPDESK_PHONE_NUMBER!,
    from: process.env.TWILIO_PHONE_NUMBER!,
    twiml: twiml.toString(),
  });

  return NextResponse.json({ success: true, callSid: call.sid });
}
