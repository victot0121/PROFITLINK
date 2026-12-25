import {
  S3Client,
  PutObjectCommand,
  GetObjectCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { mkdir, writeFile, unlink, stat } from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

let client;
let r2Configuration;

export const getStorageProvider = () => {
  const configured = process.env.STORAGE_PROVIDER?.trim().toLowerCase();

  if (configured) {
    if (configured !== "local" && configured !== "r2") {
      throw new Error("Unsupported storage provider.");
    }
    return configured;
  }

  return "local";
};

const getLocalRoot = () =>
  path.resolve(
    fileURLToPath(new URL("../../", import.meta.url)),
    process.env.LOCAL_STORAGE_DIRECTORY || "uploads"
  );

const validateLocalKey = (key) => {
  if (
    typeof key !== "string" ||
    key.includes("\0") ||
    key.includes("\\") ||
    key.includes("..") ||
    path.isAbsolute(key)
  ) {
    throw new Error("Invalid local storage key.");
  }

  const fullPath = path.resolve(getLocalRoot(), key);
  const root = path.resolve(getLocalRoot());
  if (fullPath !== root && !fullPath.startsWith(`${root}${path.sep}`)) {
    throw new Error("Invalid local storage key.");
  }
  return fullPath;
};

const getConfig = () => {
  const bucket = process.env.STORAGE_BUCKET;
  const region = process.env.STORAGE_REGION;
  const accessKeyId = process.env.STORAGE_ACCESS_KEY_ID;
  const secretAccessKey = process.env.STORAGE_SECRET_ACCESS_KEY;
  const endpoint = process.env.STORAGE_ENDPOINT;

  if (!bucket || !region || !accessKeyId || !secretAccessKey || !endpoint) {
    throw new Error("Secure storage is not configured.");
  }

  r2Configuration = { bucket, region, endpoint };

  if (!client) {
    client = new S3Client({
      region,
      endpoint,
      forcePathStyle: process.env.STORAGE_FORCE_PATH_STYLE === "true",
      credentials: { accessKeyId, secretAccessKey },
    });
  }

  return { bucket, region };
};

export const createUploadUrl = async ({
  key,
  contentType,
  contentLength,
  expiresIn = 300,
}) => {
  if (getStorageProvider() === "local") {
    return null;
  }
  const { bucket } = getConfig();
  const command = new PutObjectCommand({
    Bucket: bucket,
    Key: key,
    ContentType: contentType,
    ContentLength: contentLength,
  });

  return getSignedUrl(client, command, { expiresIn });
};

export const createDownloadUrl = async ({ key, expiresIn = 300 }) => {
  if (getStorageProvider() === "local") {
    return null;
  }
  const { bucket } = getConfig();
  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: key,
  });

  return getSignedUrl(client, command, { expiresIn });
};

export const verifyStoredObjectExists = async ({ key }) => {
  if (getStorageProvider() === "local") {
    await getLocalObjectMetadata({ key });
    return true;
  }

  const { bucket } = getConfig();
  await client.send(
    new HeadObjectCommand({
      Bucket: bucket,
      Key: key,
    })
  );
  return true;
};

export const getLocalFilePath = ({ key }) => validateLocalKey(key);

export const saveLocalObject = async ({
  vendorId,
  purpose,
  fileName,
  mimeType,
  buffer,
}) => {
  if (!buffer?.length) {
    throw new Error("Uploaded file is empty.");
  }

  const purposeDirectory = {
    thumbnail: "thumbnails",
    digitalFile: "digital-products",
    courseMaterial: "course-materials",
  }[purpose];

  if (!purposeDirectory) {
    throw new Error("Invalid upload purpose.");
  }

  const extension = path.extname(fileName).toLowerCase();
  const safeExtension = /^[.a-z0-9]{1,10}$/.test(extension)
    ? extension
    : "";
  const directory = path.join(
    getLocalRoot(),
    "vendors",
    String(vendorId),
    purposeDirectory
  );

  await mkdir(directory, { recursive: true });

  const key = [
    "vendors",
    String(vendorId),
    purposeDirectory,
    `${crypto.randomUUID()}${safeExtension}`,
  ].join("/");

  const fullPath = validateLocalKey(key);
  await writeFile(fullPath, buffer, { flag: "wx" });

  return {
    key,
    fileName: path.basename(fileName).slice(0, 255),
    mimeType,
    size: buffer.length,
  };
};

export const deleteLocalObject = async ({ key }) => {
  const fullPath = validateLocalKey(key);
  await unlink(fullPath).catch((error) => {
    if (error.code !== "ENOENT") throw error;
  });
};

export const getLocalObjectMetadata = async ({ key }) => {
  const fullPath = validateLocalKey(key);
  const fileStat = await stat(fullPath);
  return { fullPath, size: fileStat.size };
};

export const deleteStoredObject = async ({ key, provider }) => {
  const effectiveProvider = provider || getStorageProvider();
  if (effectiveProvider === "local") {
    await deleteLocalObject({ key });
    return;
  }
  const { bucket } = getConfig();
  await client.send(
    new DeleteObjectCommand({
      Bucket: bucket,
      Key: key,
    })
  );
};
