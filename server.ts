import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';
import { GoogleGenAI, Type } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const isProduction = process.env.NODE_ENV === 'production';

const ALLOWED_MIME = new Set([
  'application/pdf',
  'image/jpeg',
  'image/jpg',
  'image/png',
]);

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.post('/api/payslip/extract', async (req, res) => {
    try {
      const { base64Data, mimeType, userConsent } = req.body ?? {};

      if (userConsent !== true) {
        return res.status(400).json({
          error:
            'Explicit user consent is required before sending a payslip document for AI extraction.',
        });
      }

      if (typeof base64Data !== 'string' || base64Data.length < 16) {
        return res.status(400).json({ error: 'Missing payslip file payload.' });
      }

      if (typeof mimeType !== 'string' || !ALLOWED_MIME.has(mimeType.toLowerCase())) {
        return res.status(400).json({
          error: 'Unsupported file MIME type. Allowed: PDF, JPG, JPEG, PNG.',
        });
      }

      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
        return res.status(503).json({
          error:
            'AI extraction key is not configured on the server. Review and enter payslip figures manually or use offline PDF extraction.',
        });
      }

      const ai = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });

      const normalizedMime =
        mimeType.toLowerCase() === 'image/jpg' ? 'image/jpeg' : mimeType.toLowerCase();

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: normalizedMime,
                data: base64Data,
              },
            },
            {
              text:
                'Extract salary figures from this Ghanaian employee payslip. Return numeric amounts in GHS (0 if absent). For payPeriodMonth return YYYY-MM if identifiable, otherwise empty string. Include short confidenceNotes for any unclear or missing line item.',
            },
          ],
        },
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              payPeriodMonth: { type: Type.STRING },
              payPeriodLabel: { type: Type.STRING },
              employerName: { type: Type.STRING },
              basicSalary: { type: Type.NUMBER },
              allowancesTotal: { type: Type.NUMBER },
              bonusesTotal: { type: Type.NUMBER },
              overtimeHours: { type: Type.NUMBER },
              overtimeEarnings: { type: Type.NUMBER },
              grossSalary: { type: Type.NUMBER },
              ssnitDeduction: { type: Type.NUMBER },
              payeDeduction: { type: Type.NUMBER },
              otherDeductions: { type: Type.NUMBER },
              netSalary: { type: Type.NUMBER },
              confidenceNotes: {
                type: Type.ARRAY,
                items: { type: Type.STRING },
              },
            },
          },
        },
      });

      const rawJson = (response.text ?? '{}').trim();
      const parsed = JSON.parse(rawJson);
      return res.json({ extracted: parsed });
    } catch (error) {
      const msg =
        error instanceof Error ? error.message : 'Failed to extract payslip fields.';
      return res.status(500).json({ error: msg });
    }
  });

  if (!isProduction) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`SalaryPilot Ghana server listening on port ${PORT}`);
  });
}

startServer();
