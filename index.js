const express = require("express");
const app = express();
const cors = require("cors");
const dotenv = require("dotenv");
const port = 3000;
const { MongoClient, ServerApiVersion, ObjectId } = require("mongodb");
dotenv.config();
var admin = require("firebase-admin");
// Middleware
app.use(cors());
app.use(express.json());

const decodedKey = Buffer.from(process.env.FB_SERVICE_KEY, "base64").toString(
	"utf-8"
);
const serviceAccount = JSON.parse(decodedKey);

admin.initializeApp({
	credential: admin.credential.cert(serviceAccount),
});

const stripe = require("stripe")(process.env.PAYMENT_GATEWAY_KEY);

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.0kt3v1x.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;

const client = new MongoClient(uri, {
	serverApi: {
		version: ServerApiVersion.v1,
		strict: true,
		deprecationErrors: true,
	},
});

async function run() {
	try {
		// Connect the client to the server	(optional starting in v4.7)
		// await client.connect();
		const db = client.db("newspaperDB");
		const usersCollection = db.collection("users");
		const publishersCollection = db.collection("publishers");
		const articlesCollection = db.collection("articles");

		const verifyFBToken = async (req, res, next) => {
			const authHeader = req.headers.authorization;

			if (!authHeader) {
				return res.status(401).send({ message: "unauthorized acccess" });
			}

			const token = authHeader.split(" ")[1];
			if (!token) {
				return res.status(403).send({ message: "unauthorized acccess" });
			}

			try {
				const decoded = await admin.auth().verifyIdToken(token);
				req.decoded = decoded;
				next();
			} catch (error) {
				return res.status(401).send({ message: "forbidden acccess" });
			}
		};

		// Fetch all publishers from the database
		app.get("/publishers", async (req, res) => {
			try {
				const publishers = await publishersCollection.find({}).toArray(); // Get all publishers
				res.status(200).json(publishers); // Send back the publishers list
			} catch (error) {
				console.error("Error fetching publishers:", error);
				res.status(500).json({ message: "Failed to fetch publishers." });
			}
		});

		app.post("/publishers", async (req, res) => {
			const { publisherName, logoUrl } = req.body;

			if (!publisherName || !logoUrl) {
				return res
					.status(400)
					.json({ message: "Missing publisher name or logo." });
			}

			try {
				const existingPublisher = await publishersCollection.findOne({
					publisherName,
				});
				if (existingPublisher) {
					return res.status(400).json({ message: "Publisher already exists." });
				}

				const result = await publishersCollection.insertOne({
					publisherName,
					logoUrl,
				});

				res.status(201).json({
					message: "Publisher added successfully",
					insertedId: result.insertedId,
				});
			} catch (error) {
				console.error("Error adding publisher to DB:", error);
				res.status(500).json({
					message: "Internal server error during publisher creation.",
				});
			}
		});
		app.get("/users", async (req, res) => {
			const { page = 1, limit = 4 } = req.query; // Get page and limit from query parameters, default to 1 and 10
			const skip = (page - 1) * limit; // Calculate how many documents to skip based on the page
			const pageLimit = parseInt(limit); // Parse limit as integer

			try {
				// Fetch users with pagination
				const users = await usersCollection
					.find({})
					.skip(skip) // Skip the first "skip" number of users
					.limit(pageLimit) // Limit the number of users to fetch
					.toArray();

				// Get total number of users for pagination purposes
				const totalUsers = await usersCollection.countDocuments();

				// Calculate total pages based on total number of users and the limit
				const totalPages = Math.ceil(totalUsers / pageLimit);

				// Send the users along with pagination info
				res.status(200).json({
					users,
					totalPages,
				});
			} catch (error) {
				console.error("Error fetching users:", error);
				res.status(500).json({ message: "Failed to fetch users." });
			}
		});

		app.post("/users", async (req, res) => {
			const email = req.body.email;
			const userExists = await usersCollection.findOne({ email });
			if (userExists) {
				return res
					.status(200)
					.send({ message: "User Already exists", inserted: false });
			}
			const user = req.body;
			const result = await usersCollection.insertOne(user);
			res.send(result);
		});
		app.get("/users/:email/role", async (req, res) => {
			const { email } = req.params;
			try {
				const user = await usersCollection.findOne({ email });

				if (!user) {
					return res.status(404).json({ message: "User not found" });
				}

				res.json({ role: user.role });
			} catch (err) {
				console.error("Error fetching user role:", err);
				res.status(500).json({ message: "Error fetching user role" });
			}
		});

		app.put("/users/:email/update-premium", async (req, res) => {
			const { email } = req.params;
			const { premiumTaken } = req.body;

			try {
				const result = await usersCollection.updateOne(
					{ email: email },
					{ $set: { premiumTaken: premiumTaken } }
				);

				if (result.modifiedCount > 0) {
					res
						.status(200)
						.json({ message: "User subscription updated successfully!" });
				} else {
					res.status(400).json({ message: "Failed to update subscription" });
				}
			} catch (err) {
				res.status(500).json({ message: "Error updating subscription" });
			}
		});

		function getSubscriptionDuration(premiumTaken) {
			const now = new Date().getTime();
			const premiumTime = new Date(premiumTaken).getTime();

			const durationMapping = {
				"1min": 60000,
				"5days": 5 * 24 * 60 * 60 * 1000,
				"10days": 10 * 24 * 60 * 60 * 1000,
			};

			return durationMapping["1min"];
		}

		app.get("/users/:email/check-premium", async (req, res) => {
			const { email } = req.params;

			try {
				const user = await usersCollection.findOne({ email });

				if (!user) {
					return res.status(404).json({ message: "User not found" });
				}

				const currentTime = new Date().getTime();
				if (user.premiumTaken) {
					// Assuming you know the subscription durations (e.g., 1 minute, 5 days, 10 days)
					const subscriptionDuration = getSubscriptionDuration(
						user.premiumTaken
					);
					const expiryTime =
						new Date(user.premiumTaken).getTime() + subscriptionDuration;

					if (currentTime > expiryTime) {
						// Subscription expired, set premiumTaken to null
						await usersCollection.updateOne(
							{ email },
							{ $set: { premiumTaken: null } }
						);
						return res.status(200).json({ message: "Subscription expired" });
					}
				}

				res.status(200).json({ message: "User still premium" });
			} catch (err) {
				console.error("Error checking premium status:", err);
				res.status(500).json({ message: "Error checking premium status" });
			}
		});

		app.get("/users/:email/premium-status", async (req, res) => {
			const { email } = req.params;

			try {
				const user = await usersCollection.findOne({ email });
				if (!user) {
					return res.status(404).json({ message: "User not found" });
				}

				const currentTime = new Date();
				let isPremium = false;

				if (user.premiumTaken) {
					const premiumExpiry = new Date(user.premiumTaken);

					if (currentTime < premiumExpiry) {
						// Subscription is still active
						isPremium = true;
					} else {
						// Subscription has expired
						await usersCollection.updateOne(
							{ email },
							{ $set: { premiumTaken: null } }
						);
						isPremium = false;
					}
				}

				res.json({ isPremium });
			} catch (err) {
				console.error("Error checking premium status:", err);
				res.status(500).json({ message: "Error checking premium status" });
			}
		});

		app.patch("/users/:id/make-admin", async (req, res) => {
			const userId = req.params.id;

			try {
				const query = { _id: new ObjectId(userId) };

				const updateDoc = {
					$set: {
						role: "admin",
					},
				};

				const result = await usersCollection.updateOne(query, updateDoc);

				if (result.matchedCount === 0) {
					return res.status(404).json({ message: "User not found." });
				}

				if (result.modifiedCount === 0) {
					return res.status(200).json({
						message: "User is already an admin or no changes were made.",
					});
				}

				res
					.status(200)
					.json({ message: "User role updated to admin successfully." });
			} catch (error) {
				console.error("Error making user admin:", error);

				if (
					error.name === "BSONTypeError" ||
					error.message.includes("invalid ObjectId")
				) {
					return res.status(400).json({ message: "Invalid user ID format." });
				}

				res
					.status(500)
					.json({ message: "Internal server error during role update." });
			}
		});
		app.get("/articles/admin", verifyFBToken, async (req, res) => {
			const { status, publisher, tags, search } = req.query;

			try {
				// Ensure the status filter defaults to "approved" if not provided
				const query = {};
				if (status) {
					query.status = status; // Filter by status if provided
				} else {
					query.status = "approved"; // Default to only approved articles
				}

				// If publisher is provided, filter by publisherId
				if (publisher) {
					query.publisherId = publisher;
				}

				// If tags are provided, filter by tags
				if (tags) {
					query.tags = { $in: tags.split(",") }; // Split comma-separated tags
				}

				// If a search term is provided, filter by title (case-insensitive)
				if (search) {
					query.title = { $regex: search, $options: "i" };
				}

				// Fetch articles from the database
				const articles = await articlesCollection.find(query).toArray();
				res.json(articles);
			} catch (err) {
				console.error("Error fetching articles:", err);
				res.status(500).json({ message: "Error fetching articles" });
			}
		});

		// Modify the /articles endpoint to support pagination
		app.get("/articles", async (req, res) => {
			const {
				page = 1,
				limit = 4,
				isPremium,
				status,
				publisher,
				tags,
				search,
			} = req.query;

			const skip = (page - 1) * limit; // Calculate the number of documents to skip
			const pageLimit = parseInt(limit); // Convert limit to a number

			try {
				// Build the query
				const query = {};

				// Ensure isPremium is handled correctly
				if (isPremium === "true") {
					query.isPremium = true;
				}

				if (status) {
					query.status = status;
				}

				if (publisher) {
					query.publisherId = publisher;
				}

				if (tags) {
					query.tags = { $in: tags.split(",") };
				}

				if (search) {
					query.title = { $regex: search, $options: "i" };
				}

				// Fetch the articles with pagination
				const articles = await articlesCollection
					.find(query)
					.skip(skip)
					.limit(pageLimit)
					.toArray();

				// Get the total number of articles matching the query
				const totalArticles = await articlesCollection.countDocuments(query);

				// Calculate the total number of pages
				const totalPages = Math.ceil(totalArticles / pageLimit);

				res.json({
					articles,
					totalPages, // Include total pages for pagination
				});
			} catch (err) {
				res.status(500).json({ message: "Error fetching articles" });
			}
		});

		app.get("/articles/myarticle", async (req, res) => {
			const { email, status } = req.query; // Get the logged-in user's email and the status filter (approved/declined/pending)

			try {
				const query = { authorEmail: email }; // Filter articles by the logged-in user's email

				if (status) {
					query.status = status; // If a status is provided, filter by the status (approved, declined, pending)
				}

				// Fetch articles based on the user's email and status
				const articles = await articlesCollection.find(query).toArray();
				res.json(articles);
			} catch (err) {
				res.status(500).json({ message: "Error fetching articles" });
			}
		});

		app.get("/articles/:id", async (req, res) => {
			const { id } = req.params;
			try {
				const article = await articlesCollection.findOne({
					_id: new ObjectId(id),
				});

				if (article) {
					res.json(article);
				} else {
					res.status(404).json({ message: "Article not found" });
				}
			} catch (err) {
				console.error("Error fetching article:", err);
				res.status(500).json({ message: "Error fetching article details" });
			}
		});

		app.post("/articles", verifyFBToken, async (req, res) => {
			const {
				authorName,
				authorImage,
				authorEmail,
				publisher,
				title,
				publisherId,
				imageUrl,
				tags,
				description,
				createdAt,
				status,
			} = req.body;

			try {
				// 1. First check if the user exists
				const user = await usersCollection.findOne({ email: authorEmail });
				if (!user) {
					return res.status(404).json({ message: "User not found" });
				}

				// 2. Check if user is premium
				const isPremiumUser =
					user.premiumTaken && new Date(user.premiumTaken) > new Date();

				// 3. If not premium, check if they already have an article
				if (!isPremiumUser) {
					const existingArticleCount = await articlesCollection.countDocuments({
						authorEmail: authorEmail,
					});

					if (existingArticleCount > 0) {
						return res.status(400).json({
							message:
								"Normal users can only submit one article. Upgrade to premium to submit more.",
						});
					}
				}

				// 4. Proceed with article creation if checks pass
				const newArticle = {
					authorName,
					authorImage,
					authorEmail,
					publisher,
					title,
					publisherId,
					imageUrl,
					tags,
					description,
					createdAt: createdAt || new Date().toISOString(),
					status: status || "pending",
					viewCount: 0, // Initialize view count
					isPremium: false, // Default to non-premium article
				};

				const result = await articlesCollection.insertOne(newArticle);

				if (result.acknowledged) {
					res.status(201).json({
						message: "Article submitted successfully",
						articleId: result.insertedId,
					});
				} else {
					res.status(400).json({ message: "Failed to submit article" });
				}
			} catch (error) {
				console.error("Error submitting article:", error);
				res.status(500).json({ message: "Failed to submit article" });
			}
		});

		// Update Article
		app.put("/articles/:id", async (req, res) => {
			const { id } = req.params;
			const { title, description, tags, publisher, imageUrl } = req.body;

			try {
				const updateData = {
					title,
					description,
					tags,
					publisher,
					imageUrl,
					updatedAt: new Date(), // Track when the article was last updated
				};

				// Update the article in the database
				const result = await articlesCollection.updateOne(
					{ _id: new ObjectId(id) },
					{ $set: updateData }
				);

				if (result.modifiedCount > 0) {
					// Fetch the updated article and send it back in the response
					const updatedArticle = await articlesCollection.findOne({
						_id: new ObjectId(id),
					});
					res.json({
						message: "Article updated successfully",
						article: updatedArticle,
					});
				} else {
					res
						.status(404)
						.json({ message: "Article not found or no changes were made" });
				}
			} catch (err) {
				console.error("Error updating article:", err);
				res.status(500).json({ message: "Error updating article" });
			}
		});

		app.delete("/articles/:id", async (req, res) => {
			const { id } = req.params;

			try {
				const result = await articlesCollection.deleteOne({
					_id: new ObjectId(id),
				});

				if (result.deletedCount > 0) {
					res.json({ message: "Article deleted successfully" });
				} else {
					res.status(404).json({ message: "Article not found" });
				}
			} catch (err) {
				console.error("Error deleting article:", err);
				res.status(500).json({ message: "Error deleting article" });
			}
		});

		app.get("/articles/slid/top-viewed", async (req, res) => {
			try {
				// Fetch the top 3 most viewed articles, sorted by viewCount in descending order
				const topArticles = await articlesCollection
					.find({}) // Find all articles
					.sort({ viewCount: -1 }) // Sort by viewCount in descending order
					.limit(3) // Limit to top 3 articles
					.toArray(); // Convert to an array

				if (topArticles.length === 0) {
					return res
						.status(404)
						.json({ message: "No top viewed articles found." });
				}

				res.json(topArticles); // Return the top articles
			} catch (error) {
				console.error("Error fetching top articles:", error); // Log any errors
				res.status(500).json({ message: "Error fetching top articles" }); // Return error message
			}
		});

		app.put("/articles/:id/approve", async (req, res) => {
			const { id } = req.params;
			try {
				const result = await articlesCollection.updateOne(
					{ _id: new ObjectId(id) },
					{ $set: { status: "approved" } }
				);
				if (result.modifiedCount > 0) {
					res.json({ message: "Article approved" });
				} else {
					res.status(404).json({ message: "Article not found" });
				}
			} catch (err) {
				res.status(500).json({ message: "Error updating article" });
			}
		});

		app.put("/articles/:id/decline", async (req, res) => {
			const { id } = req.params;
			const { reason } = req.body;
			try {
				const result = await articlesCollection.updateOne(
					{ _id: new ObjectId(id) },
					{ $set: { status: "declined", declineReason: reason } }
				);
				if (result.modifiedCount > 0) {
					res.json({ message: "Article declined" });
				} else {
					res.status(404).json({ message: "Article not found" });
				}
			} catch (err) {
				res.status(500).json({ message: "Error updating article" });
			}
		});

		app.put("/articles/:id/make-premium", async (req, res) => {
			const { id } = req.params;
			try {
				const result = await articlesCollection.updateOne(
					{ _id: new ObjectId(id) },
					{ $set: { isPremium: true } }
				);
				if (result.modifiedCount > 0) {
					res.json({ message: "Article marked as premium" });
				} else {
					res.status(404).json({ message: "Article not found" });
				}
			} catch (err) {
				res.status(500).json({ message: "Error updating article" });
			}
		});

		// Increase view count when the article details page is visited
		app.put("/articles/:id/increase-view", async (req, res) => {
			const { id } = req.params;
			try {
				const result = await articlesCollection.updateOne(
					{ _id: new ObjectId(id) },
					{ $inc: { viewCount: 1 } } // Increment view count by 1
				);

				if (result.modifiedCount > 0) {
					res.json({ message: "View count updated" });
				} else {
					res.status(404).json({ message: "Article not found" });
				}
			} catch (err) {
				res.status(500).json({ message: "Error updating view count" });
			}
		});

		app.post("/create-payment-intent", async (req, res) => {
			const { amountInCents, email, subscriptionPeriod } = req.body;

			// Calculate expiration date based on subscription period
			let duration = 0;
			if (subscriptionPeriod === "1min") {
				duration = 1 * 60 * 1000; // 1 minute
			} else if (subscriptionPeriod === "5days") {
				duration = 5 * 24 * 60 * 60 * 1000; // 5 days
			} else if (subscriptionPeriod === "10days") {
				duration = 10 * 24 * 60 * 60 * 1000; // 10 days
			}

			const expirationDate = new Date(Date.now() + duration);

			try {
				// Create the payment intent first
				const paymentIntent = await stripe.paymentIntents.create({
					amount: amountInCents,
					currency: "usd",
					payment_method_types: ["card"],
					metadata: {
						email,
						subscriptionPeriod,
						expirationDate: expirationDate.toISOString(),
					},
				});

				// Update user's premium status in database
				const updateResult = await usersCollection.updateOne(
					{ email },
					{ $set: { premiumTaken: expirationDate } }
				);

				if (updateResult.modifiedCount === 0) {
					console.warn(`User ${email} not found when updating premium status`);
				}

				res.json({
					clientSecret: paymentIntent.client_secret,
					expirationDate: expirationDate.toISOString(),
				});
			} catch (error) {
				console.error("Payment intent error:", error);
				res.status(500).json({ error: error.message });
			}
		});

		app.get("/articles/stat/publisher-stats", async (req, res) => {
			try {
				const stats = await articlesCollection
					.aggregate([
						{
							$group: {
								_id: "$publisher",
								articleCount: { $sum: 1 },
							},
						},
						{ $sort: { articleCount: -1 } }, // Sort by count descending
					])
					.toArray();

				res.json(stats);
			} catch (error) {
				console.error("Error fetching publisher stats:", error);
				res.status(500).json({ message: "Error fetching publisher stats" });
			}
		});

		app.get("/users/stats", async (req, res) => {
			try {
				const totalUsers = await usersCollection.countDocuments(); // Get total count of users
				const normalUsers = await usersCollection.countDocuments({
					premiumTaken: { $exists: false },
				}); // Get count of normal users
				const premiumUsers = await usersCollection.countDocuments({
					premiumTaken: { $exists: true },
				}); // Get count of premium users

				res.json({
					totalUsers,
					normalUsers,
					premiumUsers,
				});
			} catch (error) {
				console.error("Error fetching user stats:", error);
				res.status(500).json({ message: "Error fetching user stats" });
			}
		});
	} finally {
		// Ensures that the client will close when you finish/error
		// await client.close();
	}
}
run().catch(console.dir);

app.get("/", (req, res) => {
	res.send("Hello Reader....");
});

app.listen(port, () => {
	console.log(`Newspaper app listening on port ${port}`);
});
