package com.planb.personal;
public class LocalModelPolicyTest{
 public static void main(String[] args){
  if(!LocalModelPolicy.model("qwen2.5:0.5b")||LocalModelPolicy.model("model-cloud")||LocalModelPolicy.model("https://remote")||LocalModelPolicy.model("x/y")||!LocalModelPolicy.prompt("Oi")||LocalModelPolicy.prompt(" "))throw new AssertionError("policy");
  if(!LocalModelPolicy.route("/api/generate").equals("http://127.0.0.1:11434/api/generate"))throw new AssertionError("endpoint");
  for(String path:new String[]{"/api/pull","/api/chat","https://remote","/api/generate?x"}){try{LocalModelPolicy.route(path);throw new AssertionError("unsafe endpoint");}catch(IllegalArgumentException expected){}}
  System.out.println("PASS: Android local-model endpoint and input policy");
 }
}
