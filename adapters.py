"""在这里接入自己的模型。所有版本应固定权重、词表和预处理配置。"""
def estimate(question,version):
    raise NotImplementedError('ETT 估计器待接入')
def tokenize(blocks,version):
    """返回 token_ids 和 attention_mask，形状均为 N×L。"""
    raise NotImplementedError
def text_embedding(ids,mask,version):
    """返回每个文本块的特征 N×D。"""
    raise NotImplementedError
def vision_embedding(patches,version):
    """输入 P×3×S×S，返回 P×D。"""
    raise NotImplementedError
def propose(feedback,active_policy):
    """返回候选配置，不自动发布。"""
    raise NotImplementedError
