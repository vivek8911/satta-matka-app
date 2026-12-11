FROM node:18-alpine

# Set working directory
WORKDIR /app

# Copy package files
COPY package*.json ./

# Install dependencies
RUN npm ci --only=production

# Copy application (.dockerignore keeps .env, node_modules and tests out of the image;
# pass configuration with `docker run --env-file` or your orchestrator instead)
COPY . .

# Expose port
EXPOSE 5000

# Health check (follows PORT; fails if the server or the database is down)
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "require('http').get('http://localhost:' + (process.env.PORT || 5000) + '/api/health', (r) => process.exit(r.statusCode === 200 ? 0 : 1)).on('error', () => process.exit(1))"

# Start application
CMD ["npm", "start"]
