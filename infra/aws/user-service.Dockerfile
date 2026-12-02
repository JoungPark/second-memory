FROM public.ecr.aws/lambda/nodejs:24 AS build

RUN dnf install -y zip && dnf clean all \
    && npm install --global pnpm@12.21.0

WORKDIR /workspace
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json turbo.json ./
COPY packages/shared-types packages/shared-types
COPY services/user-service services/user-service

RUN pnpm install --frozen-lockfile \
    && pnpm exec turbo run build --filter=@second-memory/user-service \
    && pnpm --filter @second-memory/user-service deploy --legacy --prod --node-linker hoisted --ignore-scripts /package

WORKDIR /package
RUN test -f dist/main.js \
    && mkdir /asset \
    && zip -qr /asset/user-service.zip dist node_modules package.json

FROM scratch AS artifact
COPY --from=build /asset/ /
