'use strict';

const getPagination = ({ page = 1, limit = 20 } = {}) => ({ page, limit, skip: (page - 1) * limit });

const buildMeta = (total, page, limit) => {
  const totalPages = Math.ceil(total / limit);
  return { total, page, limit, totalPages, hasNext: page < totalPages, hasPrev: page > 1 };
};

module.exports = { getPagination, buildMeta };
