/**
 * The SMTP client against a fake server on 127.0.0.1 — no network, nothing
 * sent. The fake speaks just enough SMTP to record the conversation.
 */
import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import net from "node:net";
import { SmtpError, buildMessage, sendSmtpMail, type SmtpConfig } from "./smtp.server";

interface Session {
  commands: string[];
  data: string;
}

let server: net.Server;
let port = 0;
let authReply = "235 ok";
const sessions: Session[] = [];

beforeAll(async () => {
  server = net.createServer((socket) => {
    const s: Session = { commands: [], data: "" };
    sessions.push(s);
    let buffer = "";
    let inData = false;
    socket.write("220 fake ready\r\n");
    socket.on("data", (chunk) => {
      buffer += chunk.toString("utf8");
      for (;;) {
        if (inData) {
          const end = buffer.indexOf("\r\n.\r\n");
          if (end < 0) return;
          s.data = buffer.slice(0, end);
          buffer = buffer.slice(end + 5);
          inData = false;
          socket.write("250 queued\r\n");
          continue;
        }
        const i = buffer.indexOf("\r\n");
        if (i < 0) return;
        const line = buffer.slice(0, i);
        buffer = buffer.slice(i + 2);
        s.commands.push(line);
        if (line.startsWith("EHLO")) socket.write("250-fake\r\n250-AUTH PLAIN\r\n250 8BITMIME\r\n");
        else if (line.startsWith("AUTH")) socket.write(`${authReply}\r\n`);
        else if (line.startsWith("MAIL") || line.startsWith("RCPT")) socket.write("250 ok\r\n");
        else if (line === "DATA") {
          inData = true;
          socket.write("354 go on\r\n");
        } else if (line === "QUIT") socket.end("221 bye\r\n");
      }
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  port = (server.address() as net.AddressInfo).port;
});
afterAll(() => server.close());

const cfg = (): SmtpConfig => ({
  host: "127.0.0.1",
  port,
  security: "none",
  user: "demo@example.test",
  password: "not-a-real-password",
});

const decodedBody = (data: string) =>
  Buffer.from(data.split("\r\n\r\n")[1].replace(/\r\n/g, ""), "base64").toString("utf8");

describe("sendSmtpMail", () => {
  test("authenticates, addresses the envelope and sends the message", async () => {
    authReply = "235 ok";
    await sendSmtpMail(cfg(), {
      from: "demo@example.test",
      to: "operator@example.test",
      replyTo: "lead@example.test",
      subject: "New Lead - Demo PRM",
      text: "Imię: Żaneta\n.\nline after a dot",
    });
    const s = sessions[sessions.length - 1];
    const auth = s.commands.find((c) => c.startsWith("AUTH PLAIN "))!;
    expect(Buffer.from(auth.slice(11), "base64").toString()).toBe(
      "\0demo@example.test\0not-a-real-password",
    );
    expect(s.commands).toContain("MAIL FROM:<demo@example.test>");
    expect(s.commands).toContain("RCPT TO:<operator@example.test>");
    expect(s.data).toContain("Subject: New Lead - Demo PRM\r\n");
    expect(s.data).toContain("Reply-To: lead@example.test\r\n");
    expect(decodedBody(s.data)).toBe("Imię: Żaneta\r\n.\r\nline after a dot");
  });

  test("a refused login is an error with the server's code", async () => {
    authReply = "535 authentication failed";
    const err = await sendSmtpMail(cfg(), {
      from: "demo@example.test",
      to: "operator@example.test",
      subject: "x",
      text: "x",
    }).catch((e) => e);
    expect(err).toBeInstanceOf(SmtpError);
    expect((err as SmtpError).code).toBe(535);
    authReply = "235 ok";
  });

  test("no unencrypted connection to anything but this machine", async () => {
    await expect(
      sendSmtpMail(
        { ...cfg(), host: "mail.example.test" },
        { from: "a@example.test", to: "b@example.test", subject: "x", text: "x" },
      ),
    ).rejects.toThrow("only to this machine");
  });
});

describe("buildMessage", () => {
  test("an address cannot smuggle in a header", () => {
    expect(() =>
      buildMessage({
        from: "a@example.test",
        to: "b@example.test",
        replyTo: "lead@example.test\r\nBcc: someone@example.test",
        subject: "x",
        text: "x",
      }),
    ).toThrow(SmtpError);
  });

  test("a subject stays on one line; non-ASCII is encoded", () => {
    const msg = buildMessage({
      from: "a@example.test",
      to: "b@example.test",
      subject: "Nowy lead\r\nBcc: x@example.test — Łódź",
      text: "x",
    });
    const subject = msg.split("\r\n").find((l) => l.startsWith("Subject: "))!;
    expect(subject).toMatch(/^Subject: =\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/);
    expect(msg).not.toContain("\r\nBcc:");
  });
});
