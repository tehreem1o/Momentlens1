import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import multer from 'multer';
import fs from 'node:fs';
import path from 'node:path';
import { GoogleGenerativeAI } from '@google/generative-ai';

const app = express();
app.use(cors());
app.use(express.json());
const uploadDir = path.resolve('uploads');
fs.mkdirSync(uploadDir, { recursive:true });
app.use('/uploads', express.static(uploadDir));

const userSchema = new mongoose.Schema({name:String,email:{type:String,unique:true},passwordHash:String,role:{type:String,enum:['admin','guest','photographer'],default:'guest'}},{timestamps:true});
const eventSchema = new mongoose.Schema({name:{type:String,required:true},date:Date,inviteCode:{type:String,unique:true},createdBy:{type:mongoose.Schema.Types.ObjectId,ref:'User'}},{timestamps:true});
const photoSchema = new mongoose.Schema({event:{type:mongoose.Schema.Types.ObjectId,ref:'Event',required:true},uploadedBy:{type:mongoose.Schema.Types.ObjectId,ref:'User'},filename:String,originalName:String,description:String,doNotPublish:{type:Boolean,default:false}},{timestamps:true});
const User=mongoose.model('User',userSchema), Event=mongoose.model('Event',eventSchema), Photo=mongoose.model('Photo',photoSchema);

function auth(req,res,next){
  const header=req.headers.authorization||'';
  try { req.user=jwt.verify(header.replace(/^Bearer /,''),process.env.JWT_SECRET); next(); }
  catch { res.status(401).json({message:'Please sign in again.'}); }
}
function allow(...roles){return (req,res,next)=>roles.includes(req.user.role)?next():res.status(403).json({message:'You do not have permission for this action.'});}
function photoJson(p){return {_id:p._id,url:`/uploads/${p.filename}`,description:p.description,doNotPublish:p.doNotPublish};}
const storage=multer.diskStorage({destination:(req,file,cb)=>cb(null,uploadDir),filename:(req,file,cb)=>cb(null,`${Date.now()}-${Math.random().toString(36).slice(2)}${path.extname(file.originalname).toLowerCase()}`)});
const upload=multer({storage,limits:{fileSize:8*1024*1024},fileFilter:(req,file,cb)=>cb(null,file.mimetype.startsWith('image/'))});

app.post('/api/auth/login',async(req,res)=>{
  const user=await User.findOne({email:req.body.email});
  if(!user||!await bcrypt.compare(req.body.password,user.passwordHash))return res.status(401).json({message:'Invalid email or password.'});
  const token=jwt.sign({id:user._id,role:user.role,name:user.name},process.env.JWT_SECRET,{expiresIn:'8h'});
  res.json({token,user:{name:user.name,role:user.role,email:user.email}});
});
app.get('/api/auth/me',auth,async(req,res)=>{const user=await User.findById(req.user.id).select('name email role');res.json({user});});
app.get('/api/events',auth,async(req,res)=>{const events=await Event.find().sort({createdAt:-1});res.json({events});});
app.post('/api/events',auth,allow('admin'),async(req,res)=>{
  const code=Math.random().toString(36).slice(2,8).toUpperCase();
  const event=await Event.create({name:req.body.name,date:req.body.date||null,inviteCode:code,createdBy:req.user.id});
  res.status(201).json({event});
});
app.get('/api/events/:id/photos',auth,async(req,res)=>{
  const event=await Event.findById(req.params.id);if(!event)return res.status(404).json({message:'Event not found.'});
  const photos=await Photo.find({event:event._id}).sort({createdAt:-1});
  res.json({photos:photos.map(photoJson)});
});
app.post('/api/events/:id/photos',auth,allow('admin','photographer'),upload.single('photo'),async(req,res)=>{
  const event=await Event.findById(req.params.id);if(!event)return res.status(404).json({message:'Event not found.'});
  if(!req.file)return res.status(400).json({message:'Choose an image file.'});
  const photo=await Photo.create({event:event._id,uploadedBy:req.user.id,filename:req.file.filename,originalName:req.file.originalname});
  res.status(201).json({photo:photoJson(photo)});
});
app.post('/api/photos/:id/describe',auth,allow('admin','photographer'),async(req,res)=>{
  const photo=await Photo.findById(req.params.id);if(!photo)return res.status(404).json({message:'Photo not found.'});
  if(!process.env.GEMINI_API_KEY)return res.json({description:'AI is not configured. Add GEMINI_API_KEY to .env; the photo remains available in the gallery.'});
  try {
    const genAI=new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    const model=genAI.getGenerativeModel({model:process.env.GEMINI_MODEL||'gemini-2.5-flash'});
    const bytes=fs.readFileSync(path.join(uploadDir,photo.filename));
    const prompt='Describe this event photograph in one or two neutral sentences. Do not identify people, infer sensitive traits, or guess names. Mention only visible non-sensitive scene details.';
    const result=await model.generateContent([prompt,{inlineData:{data:bytes.toString('base64'),mimeType:'image/jpeg'}}]);
    const description=result.response.text();
    photo.description=description;await photo.save();
    res.json({description});
  } catch(error){res.status(200).json({description:'AI service is temporarily unavailable. You can continue using the gallery.',detail:process.env.NODE_ENV==='development'?error.message:undefined});}
});
app.get('/api/health',(req,res)=>res.json({status:'ok'}));

async function start(){
  if(!process.env.JWT_SECRET)throw new Error('JWT_SECRET is required. Copy .env.example to .env.');
  await mongoose.connect(process.env.MONGODB_URI||'mongodb://127.0.0.1:27017/momentlens');
  if(process.env.SEED_ADMIN==='true' && !await User.findOne({email:'admin@momentlens.local'})){
    await User.create({name:'MomentLens Admin',email:'admin@momentlens.local',passwordHash:await bcrypt.hash('ChangeMe123!',12),role:'admin'});
  }
  app.listen(process.env.PORT||4000,()=>console.log(`MomentLens API running on ${process.env.PORT||4000}`));
}
start().catch(error=>{console.error(error);process.exit(1);});
