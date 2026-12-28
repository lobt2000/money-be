import type { FastifyPluginAsyncTypebox } from "@fastify/type-provider-typebox";
import { Type } from "@sinclair/typebox";
import { IdParams, Nullable } from "../../shared/schemas.js";
import { addMessage, createChat, deleteChat, listChats, listMessages } from "./chat.service.js";

const MessageSchema = Type.Object({
  message_id: Type.String(),
  chat_id: Type.String(),
  sender_id: Type.String(),
  text: Type.String(),
  send_date: Type.Unsafe<Date>({ type: "string", format: "date-time" }),
});

const ChatSchema = Type.Object({
  chat_id: Type.String(),
  user1_id: Type.String(),
  user2_id: Type.String(),
  wallet_1: Type.String(),
  wallet_2: Type.String(),
  last_message: Nullable(MessageSchema),
});

const PageQuery = Type.Object({
  page: Type.Integer({ minimum: 0, default: 0 }),
  limit: Type.Integer({ minimum: 1, maximum: 100, default: 30 }),
});

const NewMessage = Type.Object({
  chat_id: Type.String({ minLength: 1 }),
  text: Type.String({ minLength: 1, maxLength: 2000, pattern: "\\S" }),
});

export const chatRoutes: FastifyPluginAsyncTypebox = async (app) => {
  app.addHook("preHandler", app.authenticate);

  app.get("/", { schema: { response: { 200: Type.Array(ChatSchema) } } }, (request) =>
    listChats(app.pool, request.currentUser.id),
  );

  app.post(
    "/create",
    { schema: { body: Type.Object({ user_reciever_id: Type.String() }), response: { 201: ChatSchema } } },
    async (request, reply) =>
      reply.code(201).send(await createChat(app.pool, request.currentUser.id, request.body.user_reciever_id)),
  );

  app.get(
    "/message/:id",
    {
      schema: {
        params: IdParams,
        querystring: PageQuery,
        response: { 200: Type.Object({ messages: Type.Array(MessageSchema), has_more: Type.Boolean() }) },
      },
    },
    (request) =>
      listMessages(app.pool, request.currentUser.id, request.params.id, request.query.page, request.query.limit),
  );

  app.post(
    "/message/add",
    { schema: { body: NewMessage, response: { 201: MessageSchema } } },
    async (request, reply) => {
      const { chat_id, text } = request.body;
      const { message, recieverId } = await addMessage(app.pool, request.currentUser.id, chat_id, text.trim());
      app.sockets.send(recieverId, { event: "get_message", chat_id, message });
      return reply.code(201).send(message);
    },
  );

  app.delete("/:id", { schema: { params: IdParams } }, async (request, reply) => {
    await deleteChat(app.pool, request.currentUser.id, request.params.id);
    return reply.code(204).send();
  });
};
