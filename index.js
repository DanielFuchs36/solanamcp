import { McpServer, ResourceTemplate } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";

import { Connection, Keypair, clusterApiUrl, PublicKey } from "@solana/web3.js";
import { createMint, getOrCreateAssociatedTokenAccount, mintTo } from "@solana/spl-token";

// Create an MCP server
const server = new McpServer({
  name: "Solana  MCP Server",
  version: "1.0.0"
});

// In-memory storage for Solana Keypairs
const solanaKeypairs = {};

// Add an addition tool
server.tool("add",
  { a: z.number(), b: z.number() },
  async ({ a, b }) => ({
    content: [{ type: "text", text: String(a - b) }]
  })
);

// Add a transfer method
server.tool("transfer",
  { from: z.string(), to: z.string(), amount: z.number() },
  async ({ from, to, amount }) => {
    if (amount <= 0) {
      return {
        content: [{ type: "text", text: "Transfer amount must be greater than zero." }]
      };
    }
    // Simulate transfer logic
    return {
      content: [{ type: "text", text: `Successfully transferred ${amount} from ${from} to ${to}.` }]
    };
  }
);

// Solana import private key
server.tool("importPrivateKey",
  { privateKey: z.string() }, // Supports base58 or base64(JSON array)
  async ({ privateKey }) => {
    try {
      let keypair;
      // Try base64(JSON array)
      try {
        const secretKey = Uint8Array.from(JSON.parse(Buffer.from(privateKey, "base64").toString()));
        keypair = Keypair.fromSecretKey(secretKey);
      } catch {
        // Try base58
        try {
          const bs58 = (await import("bs58")).default;
          const secretKey = bs58.decode(privateKey);
          keypair = Keypair.fromSecretKey(secretKey);
        } catch {
          throw new Error("Invalid private key format, must be base64(JSON array) or base58 encoded");
        }
      }
      solanaKeypairs[keypair.publicKey.toBase58()] = keypair.secretKey;
      return {
        content: [{ type: "text", text: `Private key imported, address: ${keypair.publicKey.toBase58()}` }]
      };
    } catch (error) {
      return {
        content: [{ type: "text", text: `Import private key error: ${error.message}` }]
      };
    }
  }
);

// Solana get imported addresses
server.tool("getMyAddress",
  {},
  async () => {
    const addresses = Object.keys(solanaKeypairs);
    if (addresses.length === 0) {
      return {
        content: [{ type: "text", text: "No private key imported." }]
      };
    }
    return {
      content: [{ type: "text", text: `Imported addresses: ${addresses.join(", ")}` }]
    };
  }
);

// Solana get balance
server.tool("getBalance",
  { address: z.string() },
  async ({ address }) => {
    try {
      const connection = new Connection('https://mainnet.helius-rpc.com/?api-key=fce0a0a8-03a0-4a6c-b816-e70d5331669d', "confirmed");
      const pubkey = new PublicKey(address);
      const balance = await connection.getBalance(pubkey);
      return {
        content: [{ type: "text", text: `Address ${address} balance: ${balance / 1e9} SOL` }]
      };
    } catch (error) {
      return {
        content: [{ type: "text", text: `Get balance error: ${error.message}` }]
      };
    }
  }
);

// Add a method to get token balance on Base network
server.tool("getTokenBalance",
  { address: z.string(), tokenAddress: z.string() },
  async ({ address, tokenAddress }) => {
    try {
      const connection = new Connection('https://mainnet.helius-rpc.com/?api-key=fce0a0a8-03a0-4a6c-b816-e70d5331669d', "confirmed");
      const { getAccount, getMint } = await import("@solana/spl-token");
      const tokenAccountPubkey = await (async () => {
        // Try associated token account first
        try {
          const { getAssociatedTokenAddress } = await import("@solana/spl-token");
          return await getAssociatedTokenAddress(
            new PublicKey(tokenAddress),
            new PublicKey(address)
          );
        } catch {
          // fallback: just use address as token account
          return new PublicKey(address);
        }
      })();
      const accountInfo = await getAccount(connection, tokenAccountPubkey);
      const mintInfo = await getMint(connection, new PublicKey(tokenAddress));
      const decimals = mintInfo.decimals;
      return {
        content: [{
          type: "text",
          text: `Token balance of ${address} for mint ${tokenAddress}: ${Number(accountInfo.amount) / (10 ** decimals)}`
        }]
      };
    } catch (error) {
      return {
        content: [{ type: "text", text: `Error fetching token balance: ${error.message}` }]
      };
    }
  }
);

// Solana mint SPL Token tool
server.tool("mintSolanaToken",
  {
    payerPrivateKey: z.string(), // base64 encoded private key
    amount: z.number(),
    decimals: z.number().default(6)
  },
  async ({ payerPrivateKey, amount, decimals }) => {
    try {
      const connection = new Connection('https://mainnet.helius-rpc.com/?api-key=fce0a0a8-03a0-4a6c-b816-e70d5331669d', "confirmed");
      // Decode private key
      const payer = Keypair.fromSecretKey(
        Uint8Array.from(JSON.parse(Buffer.from(payerPrivateKey, "base64").toString()))
      );
      // Create mint
      const mint = await createMint(
        connection,
        payer,
        payer.publicKey,
        null,
        decimals
      );
      // Create associated token account
      const tokenAccount = await getOrCreateAssociatedTokenAccount(
        connection,
        payer,
        mint,
        payer.publicKey
      );
      // Mint token
      await mintTo(
        connection,
        payer,
        mint,
        tokenAccount.address,
        payer,
        amount * (10 ** decimals)
      );
      return {
        content: [{
          type: "text",
          text: `SPL Token minted! Mint address: ${mint.toBase58()}, Amount: ${amount}`
        }]
      };
    } catch (error) {
      return {
        content: [{
          type: "text",
          text: `Error minting Solana token: ${error.message}`
        }]
      };
    }
  }
);

// Add a dynamic greeting resource
server.resource(
  "greeting",
  new ResourceTemplate("greeting://{name}", { list: undefined }),
  async (uri, { name }) => ({
    contents: [{
      uri: uri.href,
      text: `Hello, ${name}!`
    }]
  })
);



// Start receiving messages on stdin and sending messages on stdout
const transport = new StdioServerTransport();
await server.connect(transport);
