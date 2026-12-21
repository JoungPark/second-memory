This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

Start the development server from the repository root or from `apps/web`:

```bash
pnpm web:dev
# or from apps/web
pnpm dev
```

The dev script runs `next dev --experimental-https`. Open [https://localhost:3000](https://localhost:3000) in your browser. Local development uses HTTPS because deployed AWS Lambda endpoints only allow HTTPS origins in `CORS_ORIGINS`; plain `http://localhost:3000` is rejected. Accept or trust the local development certificate when the browser prompts you.

Copy `.env.example` to `.env.local` and configure Firebase and the backend URLs. `NEXT_PUBLIC_USER_API_URL` serves the daily Note and Ask balances and defaults to `http://localhost:3003`. For a deployed build, set it to the `PublicUserServiceUrl` stack output and include the deployed web origin in User Service's `CORS_ORIGINS`. When testing against deployed AWS services from localhost, allow `https://localhost:3000` in `CORS_ORIGINS`. [User Service setup](../../services/user-service/README.md)

The signed-in header shows both credit balances and the next reset in your local time. You can retry an action directly after credits become available.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
