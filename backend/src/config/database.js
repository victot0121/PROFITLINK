import mongoose from "mongoose";

export const verifyMongoTransactionSupport = async () => {
  if (process.env.NODE_ENV === "test") {
    throw new Error(
      "Test database startup must be performed through the test application runner."
    );
  }

  const hello = await mongoose.connection.db.admin().command({ hello: 1 });
  if (!hello.setName) {
    throw new Error(
      "MongoDB transactions require a replica set or managed MongoDB deployment."
    );
  }
};

const connectDB = async () => {
  if (!process.env.MONGODB_URI?.trim()) {
    throw new Error("MONGODB_URI is not configured.");
  }

  const connection = await mongoose.connect(process.env.MONGODB_URI);
  if (process.env.NODE_ENV !== "test") {
    await verifyMongoTransactionSupport();
  }
  console.log(
    `MongoDB connected: ${connection.connection.host}`
  );
};

export default connectDB;