// routes/posts.js

import express from 'express';
import { body } from 'express-validator';
import validate from '#utils/validator';
import Post from '#models/post';
import { permission } from '#utils/authorizer';
import { sameId } from '#utils/ids';
import { logger } from '#utils/logger';
import { wantsJson } from '#utils/negotiate';

const router = express.Router();

// Post validation rules
const postValidation = [
  body('title')
    .trim()
    .isLength({ min: 3, max: 255 })
    .withMessage('Title must be between 3 and 255 characters'),

  body('content')
    .trim()
    .isLength({ min: 10 })
    .withMessage('Content must be at least 10 characters long')
];

/**
 * GET /posts - Get all posts with pagination
 */
router.get('/', async (req, res, next) => {
  try {
    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 100);
    const offset = (page - 1) * limit;

    const [posts, total] = await Promise.all([
      Post.getAllPosts({ limit, offset }),
      Post.getPostCount()
    ]);

    const payload = {
      posts,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      }
    };

    if (!wantsJson(req)) {
      return res.render('posts/index', { title: 'Posts', ...payload });
    }

    res.success('Posts retrieved successfully', payload);
  } catch (error) {
    logger.error('Error retrieving posts:', error);
    next(error);
  }
});

/**
 * GET /posts/user/:userId - Get posts by user ID
 */
router.get('/user/:userId', async (req, res, next) => {
  try {
    const userId = parseInt(req.params.userId, 10);
    if (!Number.isInteger(userId) || userId < 1) {
      return res.error('Invalid user ID', 400);
    }

    const page = Math.max(parseInt(req.query.page, 10) || 1, 1);
    const limit = Math.min(Math.max(parseInt(req.query.limit, 10) || 10, 1), 100);
    const offset = (page - 1) * limit;

    const [posts, total] = await Promise.all([
      Post.getPostsByUserId(userId, { limit, offset }),
      Post.getPostCountByUserId(userId)
    ]);

    res.success('Posts retrieved successfully', {
      posts,
      pagination: {
        total,
        page,
        limit,
        totalPages: Math.ceil(total / limit)
      }
    });
  } catch (error) {
    logger.error('Error retrieving user posts:', error);
    next(error);
  }
});

/**
 * GET /posts/new - New post form
 */
router.get('/new', (req, res) => {
  if (!req.user) {
    if (wantsJson(req)) {
      return res.error('Unauthorized', 401);
    }
    return res.redirect('/login?error=unauthorized');
  }
  return res.render('posts/form', { title: 'New post', post: null });
});

/**
 * GET /posts/:id/edit - Edit form
 */
router.get('/:id/edit', async (req, res, next) => {
  try {
    const postId = parseInt(req.params.id, 10);
    if (!Number.isInteger(postId) || postId < 1) {
      return res.error('Invalid post ID', 400);
    }
    if (!req.user) {
      return res.redirect('/login?error=unauthorized');
    }

    const post = await Post.findPostById(postId);
    if (!post) {
      return res.error('Post not found', 404);
    }
    if (req.user.role !== 'admin' && !sameId(post.user_id, req.user.id)) {
      return res.status(403).render('error', {
        title: 'Forbidden',
        message: 'Forbidden: You do not have permission to update this post',
        error: { status: 403 }
      });
    }

    return res.render('posts/form', { title: 'Edit post', post });
  } catch (error) {
    logger.error('Error loading post form:', error);
    next(error);
  }
});

/**
 * GET /posts/:id - Get post by ID
 */
router.get('/:id', async (req, res, next) => {
  try {
    const postId = parseInt(req.params.id, 10);
    if (!Number.isInteger(postId) || postId < 1) {
      return res.error('Invalid post ID', 400);
    }

    const post = await Post.findPostById(postId);

    if (!post) {
      return res.error('Post not found', 404);
    }

    if (!wantsJson(req)) {
      return res.render('posts/show', {
        title: post.title,
        post,
        canEdit: Boolean(req.user) && (req.user.role === 'admin' || sameId(post.user_id, req.user.id))
      });
    }

    res.success('Post retrieved successfully', post);
  } catch (error) {
    logger.error('Error retrieving post:', error);
    next(error);
  }
});

/**
 * POST /posts - Create a new post
 */
router.post('/', permission('create:posts'), validate(postValidation), async (req, res, next) => {
  try {
    // Ensure user is authenticated
    if (!req.user) {
      return res.error('Unauthorized', 401);
    }

    const { title, content } = req.body;
    const user_id = req.user.id;

    const postId = await Post.createPost({
      user_id,
      title,
      content
    });

    const newPost = await Post.findPostById(postId);

    if (!wantsJson(req)) {
      return res.redirect(`/posts/${postId}`);
    }

    res.success('Post created successfully', newPost);
  } catch (error) {
    logger.error('Error creating post:', error);
    next(error);
  }
});

/**
 * PUT /posts/:id - Update a post
 */
router.put('/:id', permission('update:posts'), validate(postValidation), async (req, res, next) => {
  try {
    const postId = parseInt(req.params.id, 10);
    if (!Number.isInteger(postId) || postId < 1) {
      return res.error('Invalid post ID', 400);
    }

    if (!req.user) {
      return res.error('Unauthorized', 401);
    }

    const { title, content } = req.body;

    // Check if post exists
    const post = await Post.findPostById(postId);
    if (!post) {
      return res.error('Post not found', 404);
    }

    // Check if user is authorized to update this post
    if (req.user.role !== 'admin' && !sameId(post.user_id, req.user.id)) {
      return res.error('Forbidden: You do not have permission to update this post', 403);
    }

    // Update post
    const updatedPost = await Post.updatePost(postId, { title, content });

    if (!wantsJson(req)) {
      return res.redirect(`/posts/${postId}`);
    }

    res.success('Post updated successfully', updatedPost);
  } catch (error) {
    logger.error('Error updating post:', error);
    next(error);
  }
});

router.post('/:id/update', permission('update:posts'), validate(postValidation), async (req, res, next) => {
  try {
    const postId = parseInt(req.params.id, 10);
    if (!Number.isInteger(postId) || postId < 1) {
      return res.error('Invalid post ID', 400);
    }
    if (!req.user) {
      return res.error('Unauthorized', 401);
    }

    const post = await Post.findPostById(postId);
    if (!post) {
      return res.error('Post not found', 404);
    }
    if (req.user.role !== 'admin' && !sameId(post.user_id, req.user.id)) {
      return res.error('Forbidden: You do not have permission to update this post', 403);
    }

    await Post.updatePost(postId, { title: req.body.title, content: req.body.content });
    return res.redirect(`/posts/${postId}`);
  } catch (error) {
    logger.error('Error updating post:', error);
    next(error);
  }
});

/**
 * DELETE /posts/:id - Delete a post
 */
router.delete('/:id', permission('delete:posts'), async (req, res, next) => {
  try {
    const postId = parseInt(req.params.id, 10);
    if (!Number.isInteger(postId) || postId < 1) {
      return res.error('Invalid post ID', 400);
    }

    if (!req.user) {
      return res.error('Unauthorized', 401);
    }

    // Check if post exists
    const post = await Post.findPostById(postId);
    if (!post) {
      return res.error('Post not found', 404);
    }

    // Check if user is authorized to delete this post
    if (req.user.role !== 'admin' && !sameId(post.user_id, req.user.id)) {
      return res.error('Forbidden: You do not have permission to delete this post', 403);
    }

    // Delete post
    await Post.deletePost(postId);

    if (!wantsJson(req)) {
      return res.redirect('/posts');
    }

    res.success('Post deleted successfully');
  } catch (error) {
    logger.error('Error deleting post:', error);
    next(error);
  }
});

router.post('/:id/delete', permission('delete:posts'), async (req, res, next) => {
  try {
    const postId = parseInt(req.params.id, 10);
    if (!Number.isInteger(postId) || postId < 1) {
      return res.error('Invalid post ID', 400);
    }
    if (!req.user) {
      return res.error('Unauthorized', 401);
    }

    const post = await Post.findPostById(postId);
    if (!post) {
      return res.error('Post not found', 404);
    }
    if (req.user.role !== 'admin' && !sameId(post.user_id, req.user.id)) {
      return res.error('Forbidden: You do not have permission to delete this post', 403);
    }

    await Post.deletePost(postId);
    return res.redirect('/posts');
  } catch (error) {
    logger.error('Error deleting post:', error);
    next(error);
  }
});

export default router;
