'use strict';

const send = (res, status, data, message, meta) => {
  const body = { success: true };
  if (message) body.message = message;
  if (data !== undefined) body.data = data;
  if (meta) body.meta = meta;
  return res.status(status).json(body);
};

module.exports = {
  ok: (res, data, { message, meta } = {}) => send(res, 200, data, message, meta),
  created: (res, data, message) => send(res, 201, data, message),
};
